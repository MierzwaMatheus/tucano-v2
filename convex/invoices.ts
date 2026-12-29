import { ConvexError, ObjectType, v } from "convex/values";
import {
  mutation,
  query,
  DatabaseReader,
  MutationCtx,
} from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { formatDate, todayIso } from "./lib/mcpHelpers";
import { requireUserId } from "./lib/ownership";
import {
  addMonths,
  competenceFor,
  dateInPeriod,
  invoiceDueDate,
  periodIndex,
} from "./lib/period";

type UserId = Id<"users">;
type DbCtx = { db: DatabaseReader };
type Card = Doc<"creditCards">;
type Transaction = Doc<"transactions">;
type Payment = Doc<"invoicePayments">;

interface Period {
  month: number;
  year: number;
}

interface Ledger {
  items: Transaction[];
  payments: Payment[];
}

export type InvoiceStatus = "open" | "closed" | "partial" | "paid";

export interface InvoiceSummary extends Period {
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  closingDate: number;
  dueDate: number;
  status: InvoiceStatus;
  isOverdue: boolean;
  itemCount: number;
  isCoveredByRefund: boolean;
}

export function signedCents(
  item: Pick<Transaction, "type" | "amountCents">,
): number {
  return item.type === "income" ? -item.amountCents : item.amountCents;
}

function netCents(items: Transaction[]): number {
  return items.reduce((sum, item) => sum + signedCents(item), 0);
}

function pendingOf(items: Transaction[]): Transaction[] {
  return items.filter((item) => item.status === "pending");
}

function lastSettlementIndex(payments: Payment[]): number {
  return payments.reduce(
    (last, payment, index) => (payment.settledIds.length > 0 ? index : last),
    -1,
  );
}

function inPaymentOrder(payments: Payment[]): Payment[] {
  return [...payments].sort((a, b) => a._creationTime - b._creationTime);
}

export function outstandingPartialCents(payments: Payment[]): number {
  const ordered = inPaymentOrder(payments);
  return ordered
    .slice(lastSettlementIndex(ordered) + 1)
    .reduce((sum, payment) => sum + payment.amountCents, 0);
}

function itemPeriod(item: Transaction): Period {
  return { month: item.competenceMonth, year: item.competenceYear };
}

function remainingOf({ items, payments }: Ledger): number {
  return Math.max(
    0,
    netCents(pendingOf(items)) - outstandingPartialCents(payments),
  );
}

function dueDateOf(card: Card, period: Period, items: Transaction[]): number {
  const latest = items
    .filter((item) => item.dueDate !== undefined)
    .sort((a, b) => b._creationTime - a._creationTime)[0];
  return (
    latest?.dueDate ?? invoiceDueDate(period, card.closingDay, card.paymentDay)
  );
}

function summarizeInvoice(
  card: Card,
  period: Period,
  ledger: Ledger,
  now: number,
): InvoiceSummary {
  const { items, payments } = ledger;
  const remainingCents = remainingOf(ledger);
  const closingDate = dateInPeriod(period, card.closingDay);
  const dueDate = dueDateOf(card, period, items);
  const today = todayIso(now);
  let status: InvoiceStatus =
    today >= formatDate(closingDate) ? "closed" : "open";
  if (items.length > 0 && remainingCents === 0) status = "paid";
  else if (remainingCents > 0 && payments.length > 0) status = "partial";
  return {
    month: period.month,
    year: period.year,
    totalCents: netCents(items),
    paidCents:
      netCents(items.filter((item) => item.status === "paid")) +
      outstandingPartialCents(payments),
    remainingCents,
    closingDate,
    dueDate,
    status,
    isOverdue: remainingCents > 0 && today > formatDate(dueDate),
    itemCount: items.length,
    isCoveredByRefund: remainingCents === 0 && pendingOf(items).length > 0,
  };
}

async function ownedCard(
  ctx: DbCtx,
  userId: UserId,
  cardId: Id<"creditCards">,
): Promise<Card> {
  const card = await ctx.db.get(cardId);
  if (!card || card.userId !== userId)
    throw new ConvexError("Cartão não encontrado.");
  return card;
}

function assertPeriod({ month, year }: Period): void {
  if (
    !Number.isInteger(month) ||
    month < 1 ||
    month > 12 ||
    !Number.isInteger(year)
  )
    throw new ConvexError("Mês da fatura inválido.");
}

async function invoiceLedger(
  ctx: DbCtx,
  card: Card,
  { month, year }: Period,
): Promise<Ledger> {
  const [items, payments] = await Promise.all([
    ctx.db
      .query("transactions")
      .withIndex("by_card_period", (q) =>
        q
          .eq("creditCardId", card._id)
          .eq("competenceYear", year)
          .eq("competenceMonth", month),
      )
      .collect(),
    ctx.db
      .query("invoicePayments")
      .withIndex("by_card_period", (q) =>
        q.eq("creditCardId", card._id).eq("year", year).eq("month", month),
      )
      .collect(),
  ]);
  return {
    items: items.filter((item) => item.userId === card.userId),
    payments: inPaymentOrder(payments),
  };
}

async function cardLedgers(
  ctx: DbCtx,
  card: Card,
): Promise<Map<number, Ledger & { period: Period }>> {
  const [items, payments] = await Promise.all([
    ctx.db
      .query("transactions")
      .withIndex("by_card_period", (q) => q.eq("creditCardId", card._id))
      .collect(),
    ctx.db
      .query("invoicePayments")
      .withIndex("by_card_period", (q) => q.eq("creditCardId", card._id))
      .collect(),
  ]);
  const ledgers = new Map<number, Ledger & { period: Period }>();
  const at = (period: Period) => {
    const key = periodIndex(period);
    const ledger = ledgers.get(key) ?? { period, items: [], payments: [] };
    ledgers.set(key, ledger);
    return ledger;
  };
  for (const item of items)
    if (item.userId === card.userId) at(itemPeriod(item)).items.push(item);
  for (const payment of payments)
    at({ month: payment.month, year: payment.year }).payments.push(payment);
  return new Map([...ledgers].sort(([a], [b]) => a - b));
}

function payableInvoices(
  card: Card,
  ledgers: Map<number, Ledger & { period: Period }>,
  now: number,
): InvoiceSummary[] {
  const current = periodIndex(competenceFor(now, card.closingDay));
  return [...ledgers]
    .filter(([key]) => key <= current)
    .map(([, ledger]) => summarizeInvoice(card, ledger.period, ledger, now))
    .filter((invoice) => invoice.remainingCents > 0);
}

function summarizeCard(
  card: Card,
  ledgers: Map<number, Ledger & { period: Period }>,
  now: number,
) {
  const currentPeriod = competenceFor(now, card.closingDay);
  const nextPeriod = addMonths(currentPeriod, 1);
  const nextKey = periodIndex(nextPeriod);
  const summarize = (period: Period) =>
    summarizeInvoice(
      card,
      period,
      ledgers.get(periodIndex(period)) ?? { items: [], payments: [] },
      now,
    );
  const current = summarize(currentPeriod);
  const payable = payableInvoices(card, ledgers, now);

  let usedCents = 0;
  let owedCents = 0;
  for (const [key, ledger] of ledgers) {
    const items = ledger.items.filter(
      (item) => !item.isRecurring || key <= nextKey,
    );
    usedCents +=
      netCents(pendingOf(items)) - outstandingPartialCents(ledger.payments);
    owedCents += remainingOf({ items, payments: ledger.payments });
  }
  const usedLimitCents = Math.max(0, usedCents);

  return {
    _id: card._id,
    name: card.name,
    color: card.color ?? null,
    closingDay: card.closingDay,
    paymentDay: card.paymentDay,
    isEnabled: card.isEnabled,
    creditLimitCents: card.creditLimitCents ?? null,
    usedLimitCents,
    availableLimitCents:
      card.creditLimitCents === undefined
        ? null
        : card.creditLimitCents - usedLimitCents,
    owedCents,
    current,
    next: summarize(nextPeriod),
    focus: payable[0] ?? current,
    payableCount: payable.length,
  };
}

export async function getCardSummaryForUser(
  ctx: DbCtx,
  userId: UserId,
  args: { cardId: Id<"creditCards"> },
  now = Date.now(),
) {
  const card = await ownedCard(ctx, userId, args.cardId);
  return summarizeCard(card, await cardLedgers(ctx, card), now);
}

export async function summarizeCardsForUser(
  ctx: DbCtx,
  userId: UserId,
  now = Date.now(),
) {
  const cards = await ctx.db
    .query("creditCards")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  return await Promise.all(
    cards.map(async (card) =>
      summarizeCard(card, await cardLedgers(ctx, card), now),
    ),
  );
}

export async function listPayableInvoicesForUser(
  ctx: DbCtx,
  userId: UserId,
  args: { cardId: Id<"creditCards"> },
  now = Date.now(),
): Promise<InvoiceSummary[]> {
  const card = await ownedCard(ctx, userId, args.cardId);
  return payableInvoices(card, await cardLedgers(ctx, card), now);
}

export async function summarizeInvoicesInPeriods(
  ctx: DbCtx,
  cards: Card[],
  periods: Period[],
  now: number,
): Promise<{ card: Card; invoice: InvoiceSummary }[]> {
  return await Promise.all(
    cards.flatMap((card) =>
      periods.map(async (period) => ({
        card,
        invoice: summarizeInvoice(
          card,
          period,
          await invoiceLedger(ctx, card, period),
          now,
        ),
      })),
    ),
  );
}

const invoiceArgs = {
  cardId: v.id("creditCards"),
  month: v.number(),
  year: v.number(),
};
type InvoiceArgs = ObjectType<typeof invoiceArgs>;

export async function getInvoiceForUser(
  ctx: DbCtx,
  userId: UserId,
  args: InvoiceArgs,
  now = Date.now(),
) {
  assertPeriod(args);
  const card = await ownedCard(ctx, userId, args.cardId);
  const ledger = await invoiceLedger(ctx, card, args);
  const lastSettlement = lastSettlementIndex(ledger.payments);
  return {
    card: { _id: card._id, name: card.name, isEnabled: card.isEnabled },
    ...summarizeInvoice(card, args, ledger, now),
    items: [...ledger.items].sort(
      (a, b) => b.date - a.date || b._creationTime - a._creationTime,
    ),
    payments: ledger.payments.map((payment, index) => ({
      _id: payment._id,
      amountCents: payment.amountCents,
      paidAt: payment.paidAt,
      canUndo: index >= lastSettlement,
    })),
  };
}

export const payInvoiceArgs = {
  ...invoiceArgs,
  amountCents: v.optional(v.number()),
  paidAt: v.optional(v.number()),
};

export async function payInvoiceWithAmountForUser(
  ctx: MutationCtx,
  userId: UserId,
  args: ObjectType<typeof payInvoiceArgs>,
  now = Date.now(),
) {
  assertPeriod(args);
  const card = await ownedCard(ctx, userId, args.cardId);
  const ledger = await invoiceLedger(ctx, card, args);
  const remainingCents = remainingOf(ledger);
  const isCoveredByRefund =
    remainingCents === 0 && pendingOf(ledger.items).length > 0;
  if (remainingCents === 0 && !isCoveredByRefund)
    throw new ConvexError("Esta fatura não tem nada a pagar.");

  const amountCents = args.amountCents ?? remainingCents;
  if (!Number.isInteger(amountCents) ||
    amountCents < 0 ||
    (amountCents === 0 && !isCoveredByRefund)
  )
    throw new ConvexError("O valor do pagamento precisa ser maior que zero.");
  if (amountCents > remainingCents)
    throw new ConvexError(
      "O valor do pagamento não pode passar do que falta na fatura.",
    );

  const paidAt = args.paidAt ?? now;
  if (!Number.isFinite(paidAt) || paidAt <= 0)
    throw new ConvexError("Data do pagamento inválida.");
  if (formatDate(paidAt) > todayIso(now))
    throw new ConvexError("A data do pagamento não pode ser futura.");

  const settled = amountCents === remainingCents;
  const settledItems = settled ? pendingOf(ledger.items) : [];
  await Promise.all(
    settledItems.map((item) => ctx.db.patch(item._id, { status: "paid" })),
  );
  const paymentId = await ctx.db.insert("invoicePayments", {
    userId,
    creditCardId: card._id,
    month: args.month,
    year: args.year,
    amountCents,
    paidAt,
    settledIds: settledItems.map((item) => item._id),
    createdAt: now,
  });
  return {
    paymentId,
    amountCents,
    settled,
    count: settledItems.length,
    remainingCents: remainingCents - amountCents,
  };
}

export async function undoInvoicePaymentForUser(
  ctx: MutationCtx,
  userId: UserId,
  args: { paymentId: Id<"invoicePayments"> },
) {
  const payment = await ctx.db.get(args.paymentId);
  if (!payment || payment.userId !== userId)
    throw new ConvexError("Pagamento não encontrado.");
  const card = await ownedCard(ctx, userId, payment.creditCardId);
  const { payments } = await invoiceLedger(ctx, card, payment);
  const index = payments.findIndex((p) => p._id === payment._id);
  if (index < lastSettlementIndex(payments))
    throw new ConvexError(
      "Desfaça primeiro o pagamento mais recente, que quitou a fatura.",
    );

  let restored = 0;
  for (const id of payment.settledIds) {
    const item = await ctx.db.get(id);
    if (!item || item.userId !== userId || item.status !== "paid") continue;
    await ctx.db.patch(id, { status: "pending" });
    restored++;
  }
  await ctx.db.delete(payment._id);
  return {
    cardId: payment.creditCardId,
    month: payment.month,
    year: payment.year,
    amountCents: payment.amountCents,
    restored,
  };
}

export async function partialPaidInMonthForUser(
  ctx: DbCtx,
  userId: UserId,
  { month, year }: Period,
): Promise<number> {
  const payments = await ctx.db
    .query("invoicePayments")
    .withIndex("by_user_period", (q) =>
      q.eq("userId", userId).eq("year", year).eq("month", month),
    )
    .collect();
  let total = 0;
  for (const [cardId, cardPayments] of groupByCard(payments)) {
    const partial = outstandingPartialCents(cardPayments);
    if (partial === 0) continue;
    const items = await ctx.db
      .query("transactions")
      .withIndex("by_card_period", (q) =>
        q
          .eq("creditCardId", cardId)
          .eq("competenceYear", year)
          .eq("competenceMonth", month),
      )
      .collect();
    const pendingCents = pendingOf(items)
      .filter(
        (item) =>
          item.userId === userId &&
          item.type === "expense" &&
          item.includeInStats,
      )
      .reduce((sum, item) => sum + item.amountCents, 0);
    total += Math.min(partial, pendingCents);
  }
  return total;
}

export function groupByCard(payments: Payment[]): Map<Id<"creditCards">, Payment[]> {
  const groups = new Map<Id<"creditCards">, Payment[]>();
  for (const payment of payments)
    groups.set(payment.creditCardId, [
      ...(groups.get(payment.creditCardId) ?? []),
      payment,
    ]);
  return groups;
}

export const detail = query({
  args: invoiceArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    return userId ? await getInvoiceForUser(ctx, userId, args) : null;
  },
});

export const listPayable = query({
  args: { cardId: v.id("creditCards") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    return userId ? await listPayableInvoicesForUser(ctx, userId, args) : [];
  },
});

export const cardSummaries = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    return userId ? await summarizeCardsForUser(ctx, userId) : [];
  },
});

export const undoPayment = mutation({
  args: { paymentId: v.id("invoicePayments") },
  handler: async (ctx, args) =>
    await undoInvoicePaymentForUser(ctx, await requireUserId(ctx), args),
});
