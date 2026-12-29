import { ConvexError, v } from "convex/values";
import { query, type DatabaseReader } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { summarizeInvoicesInPeriods } from "./invoices";
import { getAuthUserId } from "./lib/currentUser";
import { daysUntil, effectiveDueDate } from "./lib/dueDate";
import { partsInSaoPaulo, type Period } from "./lib/mcpHelpers";
import { addMonths, periodIndex } from "./lib/period";

type DbCtx = { db: DatabaseReader };

export const DEFAULT_UPCOMING_DAYS = 7;
export const MAX_UPCOMING_DAYS = 60;
export const OVERDUE_MONTHS_BACK = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_CARDS = 100;
const MAX_ENTRIES_PER_MONTH = 1000;

interface Due {
  name: string;
  amountCents: number;
  dueDate: number;
  daysUntilDue: number;
}

export interface UpcomingEntry extends Due {
  kind: "entry";
  id: Id<"transactions">;
}

export interface UpcomingInvoice extends Due, Period {
  kind: "invoice";
  cardId: Id<"creditCards">;
  isOpen: boolean;
}

export type UpcomingPayable = UpcomingEntry | UpcomingInvoice;

export interface Upcoming {
  payables: UpcomingPayable[];
  receivables: UpcomingEntry[];
}

function periodsAround(now: number, days: number): Period[] {
  const first = addMonths(partsInSaoPaulo(now), -OVERDUE_MONTHS_BACK);
  const last = addMonths(partsInSaoPaulo(now + days * DAY_MS), 1);
  return Array.from(
    { length: periodIndex(last) - periodIndex(first) + 1 },
    (_, offset) => addMonths(first, offset),
  );
}

async function looseEntries(
  ctx: DbCtx,
  userId: Id<"users">,
  periods: Period[],
  cardIds: Set<Id<"creditCards">>,
): Promise<Doc<"transactions">[]> {
  const months = await Promise.all(
    periods.map(({ month, year }) =>
      ctx.db
        .query("transactions")
        .withIndex("by_user_period", (q) =>
          q
            .eq("userId", userId)
            .eq("competenceYear", year)
            .eq("competenceMonth", month),
        )
        .take(MAX_ENTRIES_PER_MONTH),
    ),
  );
  return months
    .flat()
    .filter(
      (tx) =>
        tx.status === "pending" &&
        !(tx.creditCardId && cardIds.has(tx.creditCardId)),
    );
}

function byDueDate(a: Due, b: Due): number {
  return a.daysUntilDue - b.daysUntilDue || a.name.localeCompare(b.name, "pt-BR");
}

export async function listUpcomingForUser(
  ctx: DbCtx,
  userId: Id<"users">,
  { days }: { days: number },
  now = Date.now(),
): Promise<Upcoming> {
  if (!Number.isInteger(days) || days < 0 || days > MAX_UPCOMING_DAYS)
    throw new ConvexError(`Informe de 0 a ${MAX_UPCOMING_DAYS} dias.`);

  const periods = periodsAround(now, days);
  const cards = await ctx.db
    .query("creditCards")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_CARDS);
  const [entries, invoices] = await Promise.all([
    looseEntries(ctx, userId, periods, new Set(cards.map((card) => card._id))),
    summarizeInvoicesInPeriods(ctx, cards, periods, now),
  ]);

  const toEntry = (tx: Doc<"transactions">): UpcomingEntry => {
    const dueDate = effectiveDueDate(tx);
    return {
      kind: "entry",
      id: tx._id,
      name: tx.name,
      amountCents: tx.amountCents,
      dueDate,
      daysUntilDue: daysUntil(dueDate, now),
    };
  };
  const toInvoice = ({
    card,
    invoice,
  }: (typeof invoices)[number]): UpcomingInvoice => ({
    kind: "invoice",
    cardId: card._id,
    name: card.name,
    month: invoice.month,
    year: invoice.year,
    amountCents: invoice.remainingCents,
    dueDate: invoice.dueDate,
    daysUntilDue: daysUntil(invoice.dueDate, now),
    isOpen: daysUntil(invoice.closingDate, now) > 0,
  });
  const isNear = (item: Due) => item.daysUntilDue <= days;

  return {
    payables: [
      ...entries.filter((tx) => tx.type === "expense").map(toEntry),
      ...invoices
        .filter(({ invoice }) => invoice.remainingCents > 0)
        .map(toInvoice),
    ]
      .filter(isNear)
      .sort(byDueDate),
    receivables: entries
      .filter((tx) => tx.type === "income")
      .map(toEntry)
      .filter(isNear)
      .sort(byDueDate),
  };
}

export const list = query({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, args): Promise<Upcoming> => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { payables: [], receivables: [] };
    return await listUpcomingForUser(ctx, userId, {
      days: args.days ?? DEFAULT_UPCOMING_DAYS,
    });
  },
});
