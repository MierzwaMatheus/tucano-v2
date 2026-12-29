import { ConvexError, v, ObjectType } from "convex/values";
import {
  mutation,
  query,
  DatabaseReader,
  MutationCtx,
  QueryCtx,
} from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { getOwned, requireUserId } from "./lib/ownership";
import { assertEnvelopeForNewTransaction } from "./envelopes";
import { monthTotals, MonthTotals } from "./lib/monthTotals";
import { formatDate, partsInSaoPaulo, Period } from "./lib/mcpHelpers";
import {
  addMonths,
  competenceFor,
  dateInPeriod,
  invoiceDueDate,
} from "./lib/period";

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
): Promise<MonthTotals> {
  const txs = await ctx.db
    .query("transactions")
    .withIndex("by_user_period", (q) =>
      q
        .eq("userId", userId)
        .eq("competenceYear", args.year)
        .eq("competenceMonth", args.month),
    )
    .collect();
  return monthTotals(txs);
}

export const summarize = query({
  args: periodArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return monthTotals([]);
    return await summarizeForUser(ctx, userId, args);
  },
});

export const addTransactionArgs = {
  type: v.union(v.literal("income"), v.literal("expense")),
  name: v.string(),
  amountCents: v.number(),
  date: v.number(),
  dueDate: v.optional(v.number()),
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

interface AddTransactionOptions {
  competence?: Period;
}

function dueDateInMonth(
  dueDate: number | undefined,
  offset: number,
): number | undefined {
  if (dueDate === undefined || offset === 0) return dueDate;
  const { year, month, day } = partsInSaoPaulo(dueDate);
  return dateInPeriod(addMonths({ year, month }, offset), day);
}

export async function addTransactionForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof addTransactionArgs>,
  options: AddTransactionOptions = {},
) {
  if (args.isCredit && !args.creditCardId)
    throw new ConvexError("Escolha o cartão da compra.");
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

  const card =
    args.isCredit && args.creditCardId
      ? await getOwned(
          ctx.db,
          args.creditCardId,
          userId,
          "Cartão não encontrado",
        )
      : null;
  const firstPeriod =
    options.competence ?? competenceFor(args.date, card?.closingDay);
  const { month: competenceMonth, year: competenceYear } = firstPeriod;
  const dueDateAt = (offset: number) =>
    card
      ? invoiceDueDate(
          addMonths(firstPeriod, offset),
          card.closingDay,
          card.paymentDay,
        )
      : dueDateInMonth(args.dueDate, offset);

  if (!args.isRecurring && (!args.installments || args.installments <= 1)) {
    return await ctx.db.insert("transactions", {
      userId,
      type: args.type,
      name: args.name,
      description: args.description,
      amountCents: args.amountCents,
      date: args.date,
      dueDate: dueDateAt(0),
      categoryId: args.categoryId,
      status: args.status,
      isCredit: args.isCredit,
      creditCardId: card?._id,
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

  const installments = args.installments ?? 1;
  const groupId = generateId();
  const perInstallment = Math.floor(args.amountCents / installments);
  const lastInstallment =
    args.amountCents - perInstallment * (installments - 1);
  for (let i = 0; i < installments; i++) {
    const period = addMonths(firstPeriod, i);
    await ctx.db.insert("transactions", {
      userId,
      type: args.type,
      name: args.name,
      description: args.description,
      amountCents: i === installments - 1 ? lastInstallment : perInstallment,
      date: args.date,
      dueDate: dueDateAt(i),
      categoryId: args.categoryId,
      status: i === 0 ? args.status : "pending",
      isCredit: args.isCredit,
      creditCardId: card?._id,
      contactId: args.contactId,
      envelopeId: args.envelopeId,
      isRecurring: false,
      isSubscription: args.isSubscription,
      installmentGroupId: groupId,
      installmentNumber: i + 1,
      totalInstallments: installments,
      includeInStats: args.includeInStats,
      competenceMonth: period.month,
      competenceYear: period.year,
      createdAt: Date.now(),
    });
  }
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

  return {
    renewal: nextStatus === "paid" ? await findRenewal(ctx.db, tx) : null,
  };
}

export const toggleStatus = mutation({
  args: { id: v.id("transactions") },
  handler: async (ctx, args) =>
    await toggleStatusForUser(ctx, await requireUserId(ctx), args),
});

export async function renewRecurringForUser(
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
}

export const renewRecurring = mutation({
  args: { id: v.id("transactions") },
  handler: async (ctx, args) =>
    await renewRecurringForUser(ctx, await requireUserId(ctx), args),
});

export const editTransactionArgs = {
  id: v.id("transactions"),
  name: v.optional(v.string()),
  amountCents: v.optional(v.number()),
  description: v.optional(v.string()),
  categoryId: v.optional(v.union(v.id("categories"), v.null())),
  status: v.optional(v.union(v.literal("pending"), v.literal("paid"))),
  includeInStats: v.optional(v.boolean()),
  contactId: v.optional(v.union(v.id("contacts"), v.null())),
  date: v.optional(v.number()),
  creditCardId: v.optional(v.union(v.id("creditCards"), v.null())),
  dueDate: v.optional(v.union(v.number(), v.null())),
};

type EditTransactionArgs = ObjectType<typeof editTransactionArgs>;
type TransactionPatch = Partial<
  Omit<Doc<"transactions">, "_id" | "_creationTime">
>;

async function schedulePatch(
  ctx: MutationCtx,
  userId: Id<"users">,
  tx: Doc<"transactions">,
  args: EditTransactionArgs,
): Promise<TransactionPatch> {
  const dateChanged =
    args.date !== undefined && formatDate(args.date) !== formatDate(tx.date);
  const cardId =
    args.creditCardId === undefined
      ? tx.creditCardId
      : (args.creditCardId ?? undefined);
  const cardChanged =
    args.creditCardId !== undefined &&
    (cardId !== tx.creditCardId || tx.isCredit !== !!cardId);
  if (
    (dateChanged || cardChanged) &&
    (tx.recurringGroupId || tx.recurringRuleId || tx.installmentGroupId)
  )
    throw new ConvexError(
      "Data e cartão de uma parcela ou recorrência não mudam em um mês só.",
    );
  if (cardId && args.dueDate !== undefined && args.dueDate !== null)
    throw new ConvexError("No cartão, o vencimento é o da fatura.");

  const patch: TransactionPatch = {};
  if (!cardId && args.dueDate !== undefined)
    patch.dueDate = args.dueDate ?? undefined;
  if (!dateChanged && !cardChanged) return patch;

  const card = cardId
    ? await getOwned(ctx.db, cardId, userId, "Cartão não encontrado")
    : null;
  const date = dateChanged && args.date !== undefined ? args.date : tx.date;
  const competence = competenceFor(date, card?.closingDay);
  patch.date = date;
  patch.competenceMonth = competence.month;
  patch.competenceYear = competence.year;
  if (cardChanged) {
    patch.isCredit = !!card;
    patch.creditCardId = card?._id;
  }
  if (card)
    patch.dueDate = invoiceDueDate(
      competence,
      card.closingDay,
      card.paymentDay,
    );
  else if (cardChanged) patch.dueDate = args.dueDate ?? undefined;
  return patch;
}

export async function editTransactionForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: EditTransactionArgs,
) {
  const tx = await getOwned(
    ctx.db,
    args.id,
    userId,
    "Transação não encontrada",
  );
  if (args.categoryId)
    await getOwned(ctx.db, args.categoryId, userId, "Categoria não encontrada");
  if (args.contactId)
    await getOwned(ctx.db, args.contactId, userId, "Contato não encontrado");

  const patch = await schedulePatch(ctx, userId, tx, args);
  if (args.name !== undefined) patch.name = args.name;
  if (args.amountCents !== undefined) patch.amountCents = args.amountCents;
  if (args.status !== undefined) patch.status = args.status;
  if (args.includeInStats !== undefined)
    patch.includeInStats = args.includeInStats;
  if (args.description !== undefined)
    patch.description = args.description || undefined;
  if (args.categoryId !== undefined)
    patch.categoryId = args.categoryId ?? undefined;
  if (args.contactId !== undefined)
    patch.contactId = args.contactId ?? undefined;

  const changed = (Object.keys(patch) as (keyof TransactionPatch)[]).filter(
    (key) => patch[key] !== tx[key],
  );
  if (tx.recurringRuleId && changed.some((key) => key !== "status"))
    patch.isRuleOverride = true;
  await ctx.db.patch(tx._id, patch);

  if (changed.includes("contactId") && !tx.recurringRuleId)
    await shareContactWithGroup(ctx, tx, patch.contactId);
}

async function shareContactWithGroup(
  ctx: MutationCtx,
  tx: Doc<"transactions">,
  contactId: Id<"contacts"> | undefined,
) {
  const groupId = tx.recurringGroupId ?? tx.installmentGroupId;
  if (!groupId) return;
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
      .filter((t) => t._id !== tx._id && t.userId === tx.userId)
      .map((t) => ctx.db.patch(t._id, { contactId })),
  );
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

    const txs = await Promise.all(
      args.ids.map((id) =>
        getOwned(ctx.db, id, userId, "Transação não encontrada"),
      ),
    );
    await Promise.all(
      args.ids.map((id) => ctx.db.patch(id, { status: "paid" })),
    );

    const renewals: Renewal[] = [];
    for (const tx of txs) {
      if (tx.status === "paid") continue;
      const renewal = await findRenewal(ctx.db, { ...tx, status: "paid" });
      if (renewal) renewals.push(renewal);
    }
    return { count: args.ids.length, renewals };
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
