import { v } from "convex/values";
import { mutation, query, DatabaseReader } from "./_generated/server";
import { Doc } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";

export function generateId(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
}

export function getCompetence(
  purchaseDate: number,
  isCredit: boolean,
  closingDay: number,
): { competenceMonth: number; competenceYear: number } {
  const date = new Date(purchaseDate);
  const day = date.getDate();
  let month = date.getMonth() + 1;
  let year = date.getFullYear();

  if (isCredit && day >= closingDay) {
    month++;
    if (month > 12) {
      month = 1;
      year++;
    }
  }

  return { competenceMonth: month, competenceYear: year };
}

export const RENEWAL_MONTHS = 12;

export interface Renewal {
  id: Doc<"transactions">["_id"];
  name: string;
  month: number;
  year: number;
}

/**
 * Se `tx` é a última ocorrência de uma recorrência mensal, devolve o que o app
 * precisa para oferecer a renovação. Parcelas (installmentGroupId) não renovam.
 */
export async function findRenewal(
  db: DatabaseReader,
  tx: Doc<"transactions">,
): Promise<Renewal | null> {
  const groupId = tx.recurringGroupId;
  if (!groupId || tx.installmentGroupId) return null;
  const siblings = await db
    .query("transactions")
    .withIndex("by_recurring_group", (q) => q.eq("recurringGroupId", groupId))
    .collect();
  const key = (t: Doc<"transactions">) =>
    t.competenceYear * 12 + t.competenceMonth;
  const last = siblings.reduce((a, b) => (key(b) > key(a) ? b : a), tx);
  if (last._id !== tx._id) return null;
  return {
    id: tx._id,
    name: tx.name,
    month: tx.competenceMonth,
    year: tx.competenceYear,
  };
}

export const listByPeriod = query({
  args: {
    month: v.number(),
    year: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];

    const txs = await ctx.db
      .query("transactions")
      .withIndex("by_user_period", (q) =>
        q
          .eq("userId", userId)
          .eq("competenceYear", args.year)
          .eq("competenceMonth", args.month),
      )
      .order("desc")
      .collect();

    return await Promise.all(
      txs.map(async (tx) => ({
        ...tx,
        category: tx.categoryId ? await ctx.db.get(tx.categoryId) : null,
        creditCard: tx.creditCardId ? await ctx.db.get(tx.creditCardId) : null,
        contact: tx.contactId ? await ctx.db.get(tx.contactId) : null,
      })),
    );
  },
});

export const summarize = query({
  args: {
    month: v.number(),
    year: v.number(),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId)
      return { totalIncome: 0, totalExpense: 0, balance: 0, pending: 0 };

    const txs = await ctx.db
      .query("transactions")
      .withIndex("by_user_period", (q) =>
        q
          .eq("userId", userId)
          .eq("competenceYear", args.year)
          .eq("competenceMonth", args.month),
      )
      .filter((q) => q.eq(q.field("includeInStats"), true))
      .collect();

    let totalIncome = 0;
    let totalExpense = 0;
    let totalPaid = 0;
    let totalPending = 0;

    for (const tx of txs) {
      if (tx.type === "income") {
        totalIncome += tx.amountCents;
      } else {
        totalExpense += tx.amountCents;
        if (tx.status === "paid") totalPaid += tx.amountCents;
        if (tx.status === "pending") totalPending += tx.amountCents;
      }
    }

    return {
      totalIncome,
      totalExpense,
      balance: totalIncome - totalPaid,
      pending: totalPending,
    };
  },
});

export const addTransaction = mutation({
  args: {
    type: v.union(v.literal("income"), v.literal("expense")),
    name: v.string(),
    amountCents: v.number(),
    date: v.number(),
    categoryId: v.optional(v.id("categories")),
    status: v.union(v.literal("pending"), v.literal("paid")),
    isCredit: v.boolean(),
    creditCardId: v.optional(v.id("creditCards")),
    isRecurring: v.boolean(),
    isSubscription: v.optional(v.boolean()),
    installments: v.optional(v.number()),
    includeInStats: v.boolean(),
    description: v.optional(v.string()),
    contactId: v.optional(v.id("contacts")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Não autenticado");

    if (args.contactId) {
      const contact = await ctx.db.get(args.contactId);
      if (!contact || contact.userId !== userId)
        throw new Error("Contato não encontrado");
    }

    let closingDay = 1;
    if (args.isCredit && args.creditCardId) {
      const card = await ctx.db.get(args.creditCardId);
      if (card) closingDay = card.closingDay;
    }

    const { competenceMonth, competenceYear } = getCompetence(
      args.date,
      args.isCredit,
      closingDay,
    );

    if (!args.isRecurring && (!args.installments || args.installments <= 1)) {
      return await ctx.db.insert("transactions", {
        userId,
        type: args.type,
        name: args.name,
        description: args.description,
        amountCents: args.amountCents,
        date: args.date,
        categoryId: args.categoryId,
        status: args.status,
        isCredit: args.isCredit,
        creditCardId: args.creditCardId,
        contactId: args.contactId,
        isRecurring: false,
        isSubscription: args.isSubscription,
        includeInStats: args.includeInStats,
        competenceMonth,
        competenceYear,
        createdAt: Date.now(),
      });
    }

    if (args.isRecurring) {
      const groupId = generateId();
      let m = competenceMonth;
      let y = competenceYear;
      const inserts = [];
      for (let i = 0; i < 12; i++) {
        inserts.push(
          ctx.db.insert("transactions", {
            userId,
            type: args.type,
            name: args.name,
            description: args.description,
            amountCents: args.amountCents,
            date: args.date,
            categoryId: args.categoryId,
            status: i === 0 ? args.status : "pending",
            isCredit: args.isCredit,
            creditCardId: args.creditCardId,
            contactId: args.contactId,
            isRecurring: true,
            isSubscription: args.isSubscription,
            recurringGroupId: groupId,
            includeInStats: args.includeInStats,
            competenceMonth: m,
            competenceYear: y,
            createdAt: Date.now(),
          }),
        );
        m++;
        if (m > 12) {
          m = 1;
          y++;
        }
      }
      await Promise.all(inserts);
      return groupId;
    }

    if (args.installments && args.installments > 1) {
      const groupId = generateId();
      const perInstallment = Math.floor(args.amountCents / args.installments);
      const lastInstallment =
        args.amountCents - perInstallment * (args.installments - 1);
      let m = competenceMonth;
      let y = competenceYear;
      const inserts = [];
      for (let i = 0; i < args.installments; i++) {
        inserts.push(
          ctx.db.insert("transactions", {
            userId,
            type: args.type,
            name: args.name,
            description: args.description,
            amountCents:
              i === args.installments - 1 ? lastInstallment : perInstallment,
            date: args.date,
            categoryId: args.categoryId,
            status: i === 0 ? args.status : "pending",
            isCredit: args.isCredit,
            creditCardId: args.creditCardId,
            contactId: args.contactId,
            isRecurring: false,
            isSubscription: args.isSubscription,
            installmentGroupId: groupId,
            installmentNumber: i + 1,
            totalInstallments: args.installments,
            includeInStats: args.includeInStats,
            competenceMonth: m,
            competenceYear: y,
            createdAt: Date.now(),
          }),
        );
        m++;
        if (m > 12) {
          m = 1;
          y++;
        }
      }
      await Promise.all(inserts);
      return groupId;
    }
  },
});

export const toggleStatus = mutation({
  args: { id: v.id("transactions") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Não autenticado");

    const tx = await ctx.db.get(args.id);
    if (!tx) throw new Error("Transação não encontrada");

    const nextStatus = tx.status === "paid" ? "pending" : "paid";
    await ctx.db.patch(args.id, { status: nextStatus });

    // Fechou a última ocorrência de uma recorrência: o app oferece renovar.
    return {
      renewal:
        nextStatus === "paid" && tx.userId === userId
          ? await findRenewal(ctx.db, tx)
          : null,
    };
  },
});

export const renewRecurring = mutation({
  args: { id: v.id("transactions") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Não autenticado");

    const tx = await ctx.db.get(args.id);
    if (!tx || tx.userId !== userId)
      throw new Error("Transação não encontrada");
    // só renova se ainda é a última da série (evita renovar duas vezes)
    if (!(await findRenewal(ctx.db, tx)))
      throw new Error("Esta recorrência não está no último mês");

    let month = tx.competenceMonth;
    let year = tx.competenceYear;
    for (let i = 0; i < RENEWAL_MONTHS; i++) {
      month++;
      if (month > 12) {
        month = 1;
        year++;
      }
      await ctx.db.insert("transactions", {
        userId,
        type: tx.type,
        name: tx.name,
        description: tx.description,
        amountCents: tx.amountCents,
        date: tx.date,
        categoryId: tx.categoryId,
        status: "pending",
        isCredit: tx.isCredit,
        creditCardId: tx.creditCardId,
        contactId: tx.contactId,
        isRecurring: true,
        isSubscription: tx.isSubscription,
        recurringGroupId: tx.recurringGroupId,
        includeInStats: tx.includeInStats,
        competenceMonth: month,
        competenceYear: year,
        createdAt: Date.now(),
      });
    }
    return { created: RENEWAL_MONTHS, untilMonth: month, untilYear: year };
  },
});

export const editTransaction = mutation({
  args: {
    id: v.id("transactions"),
    name: v.optional(v.string()),
    amountCents: v.optional(v.number()),
    description: v.optional(v.string()),
    categoryId: v.optional(v.id("categories")),
    status: v.optional(v.union(v.literal("pending"), v.literal("paid"))),
    includeInStats: v.optional(v.boolean()),
    contactId: v.optional(v.union(v.id("contacts"), v.null())),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Não autenticado");

    const { id, contactId, ...rest } = args;
    const patch: Record<string, unknown> = { ...rest };
    if (contactId !== undefined) {
      if (contactId !== null) {
        const contact = await ctx.db.get(contactId);
        if (!contact || contact.userId !== userId)
          throw new Error("Contato não encontrado");
      }
      patch.contactId = contactId === null ? undefined : contactId;
    }
    await ctx.db.patch(id, patch);

    // O contato é da série inteira (recorrente ou parcelada), não de uma ocorrência.
    if (contactId !== undefined) {
      const tx = await ctx.db.get(id);
      const groupId = tx?.recurringGroupId ?? tx?.installmentGroupId;
      if (tx && groupId) {
        const siblings = await ctx.db
          .query("transactions")
          .withIndex(
            tx.recurringGroupId ? "by_recurring_group" : "by_installment_group",
            (q) =>
              tx.recurringGroupId
                ? q.eq("recurringGroupId", groupId)
                : q.eq("installmentGroupId", groupId),
          )
          .collect();
        await Promise.all(
          siblings
            .filter((t) => t._id !== id && t.userId === userId)
            .map((t) =>
              ctx.db.patch(t._id, {
                contactId: contactId === null ? undefined : contactId,
              }),
            ),
        );
      }
    }
  },
});

export const markManyPaid = mutation({
  args: { ids: v.array(v.id("transactions")) },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Não autenticado");

    const txs = await Promise.all(args.ids.map((id) => ctx.db.get(id)));
    for (const tx of txs) {
      if (!tx || tx.userId !== userId)
        throw new Error("Transação não encontrada");
    }
    await Promise.all(
      args.ids.map((id) => ctx.db.patch(id, { status: "paid" })),
    );

    const renewals: Renewal[] = [];
    for (const tx of txs) {
      if (!tx || tx.status === "paid") continue; // já estava paga: nada fechou agora
      const paid = { ...tx, status: "paid" as const };
      const renewal = await findRenewal(ctx.db, paid);
      if (renewal) renewals.push(renewal);
    }
    return { count: args.ids.length, renewals };
  },
});

export const deleteTransaction = mutation({
  args: {
    id: v.id("transactions"),
    mode: v.union(v.literal("single"), v.literal("thisAndFuture")),
  },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) throw new Error("Não autenticado");

    const tx = await ctx.db.get(args.id);
    if (!tx) throw new Error("Transação não encontrada");

    if (
      args.mode === "single" ||
      (!tx.recurringGroupId && !tx.installmentGroupId)
    ) {
      return await ctx.db.delete(args.id);
    }

    const isRecurring = !!tx.recurringGroupId;
    const groupId = tx.recurringGroupId ?? tx.installmentGroupId;
    const indexName = isRecurring
      ? "by_recurring_group"
      : "by_installment_group";

    const siblings = await ctx.db
      .query("transactions")
      .withIndex(indexName, (q) =>
        isRecurring
          ? q.eq("recurringGroupId", groupId)
          : q.eq("installmentGroupId", groupId),
      )
      .collect();

    const toDelete = siblings.filter(
      (t) =>
        t.competenceYear > tx.competenceYear ||
        (t.competenceYear === tx.competenceYear &&
          t.competenceMonth >= tx.competenceMonth),
    );

    await Promise.all(toDelete.map((t) => ctx.db.delete(t._id)));
  },
});
