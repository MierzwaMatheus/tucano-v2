import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { budgetMonth, isCommitted } from "./lib/budgetMonth";
import { getAuthUserId } from "./lib/currentUser";
import { partsInSaoPaulo, type Period } from "./lib/mcpHelpers";
import { getOwned, requireUserId } from "./lib/ownership";
import { addMonths, daysInMonth, periodIndex } from "./lib/period";
import {
  escapeHtml,
  formatCents,
  sendTelegramMessage,
} from "./patrimonio/telegram";

const WARNING_PERCENT = 80;
const FULL_PERCENT = 100;
const MAX_LIMIT_CHANGES = 1000;
const MAX_MONTH_TRANSACTIONS = 1000;
const COMPETENCE_OFFSETS = [-2, -1, 0, 1];
const MONTH_NAMES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];

type UserId = Id<"users">;
type CategoryId = Id<"categories">;

export interface LimitUsage {
  spentCents: number;
  committedCents: number;
  usedCents: number;
}

export interface CategoryLimit extends LimitUsage {
  categoryId: CategoryId;
  name: string;
  icon?: string;
  color?: string;
  limitCents: number;
  remainingCents: number;
}

export interface LimitEntry {
  id: Id<"transactions">;
  name: string;
  amountCents: number;
  date: number;
  isCommitted: boolean;
  isRecurring: boolean;
  installmentNumber?: number;
  totalInstallments?: number;
}

export interface CategoryLimitDetails extends LimitUsage {
  limitCents: number | null;
  entries: LimitEntry[];
  history: {
    limitCents: number | null;
    fromMonth: number;
    fromYear: number;
    createdAt: number;
  }[];
}

export interface NewExpense {
  name: string;
  amountCents: number;
  date: number;
  installments?: number;
}

function currentPeriod(now = Date.now()): Period {
  const { month, year } = partsInSaoPaulo(now);
  return { month, year };
}

function assertPeriod({ month, year }: Period): void {
  if (
    !Number.isInteger(month) ||
    !Number.isInteger(year) ||
    month < 1 ||
    month > 12 ||
    year < 2000 ||
    year > 2100
  )
    throw new ConvexError("Mês inválido.");
}

function samePeriod(a: Period, b: Period): boolean {
  return periodIndex(a) === periodIndex(b);
}

function acceptsLimit(category: Doc<"categories">): boolean {
  return category.type === "expense" || category.type === "all";
}

async function expensesOfMonth(
  ctx: QueryCtx,
  userId: UserId,
  period: Period,
): Promise<Doc<"transactions">[]> {
  const months = await Promise.all(
    COMPETENCE_OFFSETS.map((offset) => {
      const { month, year } = addMonths(period, offset);
      return ctx.db
        .query("transactions")
        .withIndex("by_user_type_period", (q) =>
          q
            .eq("userId", userId)
            .eq("type", "expense")
            .eq("competenceYear", year)
            .eq("competenceMonth", month),
        )
        .take(MAX_MONTH_TRANSACTIONS);
    }),
  );
  const expenses = months
    .flat()
    .filter((tx) => tx.includeInStats && tx.categoryId !== undefined);
  const cards = new Map<Id<"creditCards">, Doc<"creditCards"> | null>();
  for (const { creditCardId } of expenses) {
    if (creditCardId && !cards.has(creditCardId))
      cards.set(creditCardId, await ctx.db.get(creditCardId));
  }
  return expenses.filter((tx) => {
    const card = tx.creditCardId ? (cards.get(tx.creditCardId) ?? null) : null;
    return samePeriod(budgetMonth(tx, card), period);
  });
}

function usageOf(expenses: Doc<"transactions">[]): LimitUsage {
  let spentCents = 0;
  let committedCents = 0;
  for (const tx of expenses) {
    if (isCommitted(tx)) committedCents += tx.amountCents;
    else spentCents += tx.amountCents;
  }
  return { spentCents, committedCents, usedCents: spentCents + committedCents };
}

async function limitChanges(ctx: QueryCtx, categoryId: CategoryId) {
  return await ctx.db
    .query("categoryLimitChanges")
    .withIndex("by_category_from", (q) => q.eq("categoryId", categoryId))
    .order("desc")
    .take(MAX_LIMIT_CHANGES);
}

async function limitAt(
  ctx: QueryCtx,
  categoryId: CategoryId,
  period: Period,
): Promise<number | null> {
  const change = (await limitChanges(ctx, categoryId)).find(
    (row) =>
      periodIndex({ month: row.fromMonth, year: row.fromYear }) <=
      periodIndex(period),
  );
  return change?.limitCents ?? null;
}

export async function listLimitsForUser(
  ctx: QueryCtx,
  userId: UserId,
  period: Period,
): Promise<CategoryLimit[]> {
  assertPeriod(period);
  const categories = await ctx.db
    .query("categories")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_LIMIT_CHANGES);
  const limited: { category: Doc<"categories">; limitCents: number }[] = [];
  for (const category of categories) {
    if (!category.isActive || !acceptsLimit(category)) continue;
    const limitCents = await limitAt(ctx, category._id, period);
    if (limitCents !== null) limited.push({ category, limitCents });
  }
  if (limited.length === 0) return [];

  const expenses = await expensesOfMonth(ctx, userId, period);
  return limited
    .map(({ category, limitCents }) => {
      const usage = usageOf(
        expenses.filter((tx) => tx.categoryId === category._id),
      );
      return {
        categoryId: category._id,
        name: category.name,
        icon: category.icon,
        color: category.color,
        limitCents,
        ...usage,
        remainingCents: limitCents - usage.usedCents,
      };
    })
    .sort((a, b) => b.usedCents / b.limitCents - a.usedCents / a.limitCents);
}

export async function getLimitForUser(
  ctx: QueryCtx,
  userId: UserId,
  categoryId: CategoryId,
  period: Period,
): Promise<CategoryLimitDetails> {
  assertPeriod(period);
  await getOwned(ctx.db, categoryId, userId, "Categoria não encontrada");
  const expenses = (await expensesOfMonth(ctx, userId, period)).filter(
    (tx) => tx.categoryId === categoryId,
  );
  const changes = await limitChanges(ctx, categoryId);
  return {
    limitCents: await limitAt(ctx, categoryId, period),
    ...usageOf(expenses),
    entries: expenses
      .sort((a, b) => b.date - a.date)
      .map((tx) => ({
        id: tx._id,
        name: tx.name,
        amountCents: tx.amountCents,
        date: tx.date,
        isCommitted: isCommitted(tx),
        isRecurring: tx.isRecurring,
        installmentNumber: tx.installmentNumber,
        totalInstallments: tx.totalInstallments,
      })),
    history: changes.map((row) => ({
      limitCents: row.limitCents,
      fromMonth: row.fromMonth,
      fromYear: row.fromYear,
      createdAt: row.createdAt,
    })),
  };
}

export async function setLimitForUser(
  ctx: MutationCtx,
  userId: UserId,
  args: { categoryId: CategoryId; limitCents: number | null },
): Promise<void> {
  const category = await getOwned(
    ctx.db,
    args.categoryId,
    userId,
    "Categoria não encontrada",
  );
  if (args.limitCents !== null) {
    if (!Number.isInteger(args.limitCents) || args.limitCents <= 0)
      throw new ConvexError("O limite precisa ser maior que zero.");
    if (!acceptsLimit(category))
      throw new ConvexError("Só categoria de despesa ou geral aceita limite.");
  }
  const period = currentPeriod();
  if ((await limitAt(ctx, category._id, period)) === args.limitCents) return;
  await ctx.db.insert("categoryLimitChanges", {
    userId,
    categoryId: category._id,
    limitCents: args.limitCents,
    fromMonth: period.month,
    fromYear: period.year,
    createdAt: Date.now(),
  });
}

const periodArgs = { month: v.number(), year: v.number() };

export const list = query({
  args: periodArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    return userId ? await listLimitsForUser(ctx, userId, args) : [];
  },
});

export const get = query({
  args: { categoryId: v.id("categories"), ...periodArgs },
  handler: async (ctx, { categoryId, ...period }) => {
    const userId = await getAuthUserId(ctx);
    return userId
      ? await getLimitForUser(ctx, userId, categoryId, period)
      : null;
  },
});

export const set = mutation({
  args: {
    categoryId: v.id("categories"),
    limitCents: v.union(v.number(), v.null()),
  },
  handler: async (ctx, args) =>
    await setLimitForUser(ctx, await requireUserId(ctx), args),
});

export function buildLimitMessage(
  input: {
    category: string;
    limitCents: number;
    usedCents: number;
    expense: NewExpense;
  },
  period: Period,
): string {
  const { limitCents, usedCents, expense } = input;
  const category = escapeHtml(input.category);
  const isOver = usedCents > limitCents;
  const title = isOver
    ? `<b>${category} passou do limite</b>`
    : `<b>${category}: ${Math.floor((usedCents * 100) / limitCents)}% do limite</b>`;
  const balance = isOver
    ? `${formatCents(usedCents - limitCents)} acima.`
    : `Restam ${formatCents(limitCents - usedCents)} até dia ${daysInMonth(period)}.`;
  const lines = [
    title,
    `${formatCents(usedCents)} de ${formatCents(limitCents)}. ${balance}`,
  ];
  const installments = expense.installments ?? 1;
  if (installments > 1) {
    const { month, year } = partsInSaoPaulo(expense.date);
    const last = addMonths({ month, year }, installments - 1);
    lines.push(
      `${escapeHtml(expense.name)}: ${formatCents(expense.amountCents / installments)} por mês até ${MONTH_NAMES[last.month - 1]}${last.year === year ? "" : ` de ${last.year}`}.`,
    );
  }
  return lines.join("\n");
}

export async function noticeNewExpense(
  ctx: MutationCtx,
  userId: UserId,
  categoryId: CategoryId | undefined,
  expense: NewExpense,
): Promise<void> {
  if (!categoryId) return;
  const period = currentPeriod();
  const { month, year } = partsInSaoPaulo(expense.date);
  if (!samePeriod({ month, year }, period)) return;
  const limitCents = await limitAt(ctx, categoryId, period);
  if (limitCents === null) return;
  const [user, category] = await Promise.all([
    ctx.db.get(userId),
    ctx.db.get(categoryId),
  ]);
  if (!user?.telegramId || !category?.isActive) return;

  const { usedCents } = usageOf(
    (await expensesOfMonth(ctx, userId, period)).filter(
      (tx) => tx.categoryId === categoryId,
    ),
  );
  if (usedCents * 100 < limitCents * WARNING_PERCENT) return;
  const percent = usedCents > limitCents ? FULL_PERCENT : WARNING_PERCENT;
  const sent = await ctx.db
    .query("categoryLimitNotices")
    .withIndex("by_category_period", (q) =>
      q
        .eq("categoryId", categoryId)
        .eq("year", period.year)
        .eq("month", period.month),
    )
    .take(2);
  if (sent.some((notice) => notice.percent >= percent)) return;

  const noticeId = await ctx.db.insert("categoryLimitNotices", {
    userId,
    categoryId,
    ...period,
    percent,
    createdAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.categoryLimits.sendNotice, {
    noticeId,
    telegramId: user.telegramId,
    text: buildLimitMessage(
      { category: category.name, limitCents, usedCents, expense },
      period,
    ),
  });
}

export const releaseNotice = internalMutation({
  args: { noticeId: v.id("categoryLimitNotices") },
  returns: v.null(),
  handler: async (ctx, { noticeId }) => {
    if (await ctx.db.get(noticeId)) await ctx.db.delete(noticeId);
    return null;
  },
});

export const sendNotice = internalAction({
  args: {
    noticeId: v.id("categoryLimitNotices"),
    telegramId: v.string(),
    text: v.string(),
  },
  returns: v.null(),
  handler: async (ctx, { noticeId, telegramId, text }) => {
    const sent = await sendTelegramMessage(Number(telegramId), text).catch(
      () => false,
    );
    if (!sent) {
      console.error("Aviso de limite: o envio falhou.");
      await ctx.runMutation(internal.categoryLimits.releaseNotice, {
        noticeId,
      });
    }
    return null;
  },
});
