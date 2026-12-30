import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import {
  getLimitForUser,
  listLimitsForUser,
  setLimitForUser,
  type LimitUsage,
} from "../categoryLimits";
import {
  asToolError,
  formatDate,
  formatPeriod,
  parsePeriod,
  toCents,
  toReais,
  type Period,
} from "../lib/mcpHelpers";
import { resolveCategory } from "../mcpTools";

const userId = v.id("users");

function usageView(usage: LimitUsage, limitCents: number | null) {
  return {
    limit: limitCents === null ? null : toReais(limitCents),
    used: toReais(usage.usedCents),
    spent: toReais(usage.spentCents),
    committed: toReais(usage.committedCents),
    ...(limitCents === null
      ? {}
      : {
          remaining: toReais(limitCents - usage.usedCents),
          percent: Math.floor((usage.usedCents * 100) / limitCents),
        }),
  };
}

async function limitView(
  ctx: QueryCtx,
  user: Id<"users">,
  ref: string,
  period: Period,
) {
  const category = await resolveCategory(ctx.db, user, ref, "expense");
  const details = await getLimitForUser(ctx, user, category._id, period);
  return {
    category: category.name,
    month: formatPeriod(period.month, period.year),
    ...usageView(details, details.limitCents),
    entries: details.entries.map((entry) => ({
      id: entry.id,
      name: entry.name,
      amount: toReais(entry.amountCents),
      date: formatDate(entry.date),
      committed: entry.isCommitted,
      ...(entry.totalInstallments
        ? {
            installment: `${entry.installmentNumber ?? 1}/${entry.totalInstallments}`,
          }
        : {}),
    })),
    history: details.history.map((row) => ({
      limit: row.limitCents === null ? null : toReais(row.limitCents),
      fromMonth: formatPeriod(row.fromMonth, row.fromYear),
      changedAt: formatDate(row.createdAt),
    })),
  };
}

export const mcpListLimits = internalQuery({
  args: { userId, month: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const period = parsePeriod(args.month);
      const limits = await listLimitsForUser(ctx, args.userId, period);
      return {
        month: formatPeriod(period.month, period.year),
        limits: limits.map((limit) => ({
          category: limit.name,
          ...usageView(limit, limit.limitCents),
        })),
      };
    }),
});

export const mcpGetLimit = internalQuery({
  args: { userId, category: v.string(), month: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(() =>
      limitView(ctx, args.userId, args.category, parsePeriod(args.month)),
    ),
});

export const mcpSetLimit = internalMutation({
  args: { userId, category: v.string(), limit: v.number() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const category = await resolveCategory(
        ctx.db,
        args.userId,
        args.category,
        "expense",
      );
      await setLimitForUser(ctx, args.userId, {
        categoryId: category._id,
        limitCents: toCents(args.limit, "Limite") || null,
      });
      const { entries: _entries, ...view } = await limitView(
        ctx,
        args.userId,
        category._id,
        parsePeriod(undefined),
      );
      return view;
    }),
});
