import { v, ObjectType } from "convex/values";
import {
  mutation,
  query,
  MutationCtx,
  QueryCtx,
} from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { getOwned, requireUserId } from "./lib/ownership";
import { assertEnvelopeForNewTransaction } from "./envelopes";
import { createRuleForUser, deleteOccurrenceForUser } from "./recurring";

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

const periodArgs = { month: v.number(), year: v.number() };
type PeriodArgs = ObjectType<typeof periodArgs>;

export async function listByPeriodForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: PeriodArgs,
) {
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
      envelope: await envelopeLabel(ctx, tx.envelopeId),
    })),
  );
}

async function envelopeLabel(
  ctx: QueryCtx,
  envelopeId: Id<"envelopes"> | undefined,
): Promise<{ _id: Id<"envelopes">; name: string } | null> {
  if (!envelopeId) return null;
  const envelope = await ctx.db.get(envelopeId);
  return envelope ? { _id: envelope._id, name: envelope.name } : null;
}

export const listByPeriod = query({
  args: periodArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listByPeriodForUser(ctx, userId, args);
  },
});

export async function summarizeForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: PeriodArgs,
) {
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
}

export const summarize = query({
  args: periodArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId)
      return { totalIncome: 0, totalExpense: 0, balance: 0, pending: 0 };
    return await summarizeForUser(ctx, userId, args);
  },
});

export const addTransactionArgs = {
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
  envelopeId: v.optional(v.id("envelopes")),
};

export async function addTransactionForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof addTransactionArgs>,
) {
  if (args.contactId) {
    await getOwned(ctx.db, args.contactId, userId, "Contato não encontrado");
  }
  if (args.categoryId) {
    await getOwned(ctx.db, args.categoryId, userId, "Categoria não encontrada");
  }
  if (args.envelopeId) {
    await assertEnvelopeForNewTransaction(
      ctx.db,
      userId,
      args.envelopeId,
      args.isRecurring,
    );
  }

  let closingDay = 1;
  if (args.isCredit && args.creditCardId) {
    const card = await getOwned(
      ctx.db,
      args.creditCardId,
      userId,
      "Cartão não encontrado",
    );
    closingDay = card.closingDay;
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
      envelopeId: args.envelopeId,
      isRecurring: false,
      isSubscription: args.isSubscription,
      includeInStats: args.includeInStats,
      competenceMonth,
      competenceYear,
      createdAt: Date.now(),
    });
  }

  if (args.isRecurring) {
    return await createRuleForUser(
      ctx,
      userId,
      {
        type: args.type,
        name: args.name,
        description: args.description,
        amountCents: args.amountCents,
        date: args.date,
        categoryId: args.categoryId,
        contactId: args.contactId,
        creditCardId: args.isCredit ? args.creditCardId : undefined,
        isSubscription: args.isSubscription,
        includeInStats: args.includeInStats,
      },
      args.status,
    );
  }

  const installments = args.installments ?? 1;
  const groupId = generateId();
  const perInstallment = Math.floor(args.amountCents / installments);
  const lastInstallment =
    args.amountCents - perInstallment * (installments - 1);
  let m = competenceMonth;
  let y = competenceYear;
  const inserts = [];
  for (let i = 0; i < installments; i++) {
    inserts.push(
      ctx.db.insert("transactions", {
        userId,
        type: args.type,
        name: args.name,
        description: args.description,
        amountCents: i === installments - 1 ? lastInstallment : perInstallment,
        date: args.date,
        categoryId: args.categoryId,
        status: i === 0 ? args.status : "pending",
        isCredit: args.isCredit,
        creditCardId: args.creditCardId,
        contactId: args.contactId,
        envelopeId: args.envelopeId,
        isRecurring: false,
        isSubscription: args.isSubscription,
        installmentGroupId: groupId,
        installmentNumber: i + 1,
        totalInstallments: installments,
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

export const addTransaction = mutation({
  args: addTransactionArgs,
  handler: async (ctx, args) =>
    await addTransactionForUser(ctx, await requireUserId(ctx), args),
});

export async function toggleStatusForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"transactions"> },
) {
  const tx = await getOwned(
    ctx.db,
    args.id,
    userId,
    "Transação não encontrada",
  );

  const nextStatus = tx.status === "paid" ? "pending" : "paid";
  await ctx.db.patch(args.id, { status: nextStatus });
}

export const toggleStatus = mutation({
  args: { id: v.id("transactions") },
  handler: async (ctx, args) =>
    await toggleStatusForUser(ctx, await requireUserId(ctx), args),
});

export const editTransactionArgs = {
  id: v.id("transactions"),
  name: v.optional(v.string()),
  amountCents: v.optional(v.number()),
  description: v.optional(v.string()),
  categoryId: v.optional(v.id("categories")),
  status: v.optional(v.union(v.literal("pending"), v.literal("paid"))),
  includeInStats: v.optional(v.boolean()),
  contactId: v.optional(v.union(v.id("contacts"), v.null())),
};

export async function editTransactionForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof editTransactionArgs>,
) {
  await getOwned(ctx.db, args.id, userId, "Transação não encontrada");
  if (args.categoryId) {
    await getOwned(ctx.db, args.categoryId, userId, "Categoria não encontrada");
  }

  const { id, contactId, ...rest } = args;
  const patch: Record<string, unknown> = { ...rest };
  if (contactId !== undefined) {
    if (contactId !== null) {
      await getOwned(ctx.db, contactId, userId, "Contato não encontrado");
    }
    patch.contactId = contactId === null ? undefined : contactId;
  }
  await ctx.db.patch(id, patch);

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
}

export const editTransaction = mutation({
  args: editTransactionArgs,
  handler: async (ctx, args) =>
    await editTransactionForUser(ctx, await requireUserId(ctx), args),
});

export const markManyPaid = mutation({
  args: { ids: v.array(v.id("transactions")) },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);

    await Promise.all(
      args.ids.map((id) =>
        getOwned(ctx.db, id, userId, "Transação não encontrada"),
      ),
    );
    await Promise.all(
      args.ids.map((id) => ctx.db.patch(id, { status: "paid" })),
    );

    return { count: args.ids.length };
  },
});

export const deleteTransactionArgs = {
  id: v.id("transactions"),
  mode: v.union(v.literal("single"), v.literal("thisAndFuture")),
};

export async function deleteTransactionForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof deleteTransactionArgs>,
): Promise<number> {
  const tx = await getOwned(
    ctx.db,
    args.id,
    userId,
    "Transação não encontrada",
  );

  if (tx.recurringRuleId)
    return await deleteOccurrenceForUser(
      ctx,
      userId,
      tx,
      tx.recurringRuleId,
      args.mode,
    );

  if (
    args.mode === "single" ||
    (!tx.recurringGroupId && !tx.installmentGroupId)
  ) {
    await ctx.db.delete(args.id);
    return 1;
  }

  const isRecurring = !!tx.recurringGroupId;
  const groupId = tx.recurringGroupId ?? tx.installmentGroupId;
  const siblings = await ctx.db
    .query("transactions")
    .withIndex(
      isRecurring ? "by_recurring_group" : "by_installment_group",
      (q) =>
        isRecurring
          ? q.eq("recurringGroupId", groupId)
          : q.eq("installmentGroupId", groupId),
    )
    .collect();

  const toDelete = siblings.filter(
    (t) =>
      t.userId === userId &&
      (t.competenceYear > tx.competenceYear ||
        (t.competenceYear === tx.competenceYear &&
          t.competenceMonth >= tx.competenceMonth)),
  );

  await Promise.all(toDelete.map((t) => ctx.db.delete(t._id)));
  return toDelete.length;
}

export const deleteTransaction = mutation({
  args: deleteTransactionArgs,
  handler: async (ctx, args) => {
    await deleteTransactionForUser(ctx, await requireUserId(ctx), args);
  },
});
