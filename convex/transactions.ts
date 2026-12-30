import { ConvexError, v, ObjectType } from "convex/values";
import {
  mutation,
  query,
  MutationCtx,
  QueryCtx,
} from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { getOwned, requireUserId } from "./lib/ownership";
import { assertEnvelopeForNewTransaction } from "./envelopes";
import { partialPaidInMonthForUser } from "./invoices";
import {
  monthTotals,
  MonthTotals,
  withPartialPayments,
} from "./lib/monthTotals";
import { effectiveDueDate } from "./lib/dueDate";
import { formatDate, partsInSaoPaulo, Period } from "./lib/mcpHelpers";
import {
  addMonths,
  competenceFor,
  dateInPeriod,
  invoiceDueDate,
  periodIndex,
} from "./lib/period";
import { noticeNewExpense } from "./categoryLimits";
import { createRuleForUser, deleteOccurrenceForUser } from "./recurring";

export function generateId(): string {
  return Math.random().toString(36).substring(2) + Date.now().toString(36);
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
    txs.map(async (tx) => {
      const creditCard = tx.creditCardId
        ? await ctx.db.get(tx.creditCardId)
        : null;
      return {
        ...tx,
        effectiveDueDate: effectiveDueDate(tx, creditCard),
        category: tx.categoryId ? await ctx.db.get(tx.categoryId) : null,
        creditCard,
        contact: tx.contactId ? await ctx.db.get(tx.contactId) : null,
        envelope: await envelopeLabel(ctx, tx.envelopeId),
      };
    }),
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
  return withPartialPayments(
    monthTotals(txs),
    await partialPaidInMonthForUser(ctx, userId, args),
  );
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
    const id = await ctx.db.insert("transactions", {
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
    await noticeAdded(ctx, userId, args);
    return id;
  }

  if (args.isRecurring) {
    const { year, month, day } = partsInSaoPaulo(args.date);
    const shift =
      periodIndex(firstPeriod) -
      periodIndex(competenceFor(args.date, card?.closingDay));
    return await createRuleForUser(
      ctx,
      userId,
      {
        type: args.type,
        name: args.name,
        description: args.description,
        amountCents: args.amountCents,
        date:
          shift === 0
            ? args.date
            : dateInPeriod(addMonths({ year, month }, shift), day),
        dueDay:
          card || args.dueDate === undefined
            ? undefined
            : partsInSaoPaulo(args.dueDate).day,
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
  await noticeAdded(ctx, userId, args);
  return groupId;
}

async function noticeAdded(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof addTransactionArgs>,
): Promise<void> {
  if (args.type === "expense" && args.includeInStats)
    await noticeNewExpense(ctx, userId, args.categoryId, args);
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

  const edited = { ...tx, ...patch };
  const raisesSpending =
    edited.amountCents > tx.amountCents ||
    (["categoryId", "date", "includeInStats"] as const).some((key) =>
      changed.includes(key),
    );
  if (edited.type === "expense" && edited.includeInStats && raisesSpending)
    await noticeNewExpense(ctx, userId, edited.categoryId, {
      name: edited.name,
      amountCents: edited.amountCents,
      date: edited.date,
    });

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
