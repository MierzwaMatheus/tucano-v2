import { v } from "convex/values";
import {
  internalAction,
  internalMutation,
  type MutationCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  formatPeriod,
  normalizeText,
  partsInSaoPaulo,
  type Period,
} from "./lib/mcpHelpers";
import { addMonths, periodIndex } from "./lib/period";
import { competenceOf, MONTHS_AHEAD, SKIPPED_MONTH } from "./lib/recurrence";

type Tx = Doc<"transactions">;

const SERIES_PER_BATCH = 20;
const MAX_SERIES_MONTHS = 500;

interface SeriesSummary {
  groupId: string;
  userId: Id<"users">;
  name: string;
  type: Tx["type"];
  status: "active" | "cancelled";
  amount: number;
  dueDay: number;
  firstMonth: string;
  lastMonth: string;
  endsBeforeHorizon: boolean;
  months: string[];
  missingMonths: string[];
  repeatedMonths: string[];
  overrideMonth: string | null;
  otherAmounts: { month: string; amount: number }[];
}

interface BatchResult {
  dryRun: boolean;
  series: SeriesSummary[];
  alreadyMigrated: number;
  ignored: { groupId: string; reason: string }[];
  cursor: string | null;
}

interface PossibleDuplicate {
  names: string[];
  groupIds: string[];
  months: string[];
}

interface MigrationReport {
  dryRun: boolean;
  total: number;
  active: number;
  cancelled: number;
  alreadyMigrated: number;
  ignored: BatchResult["ignored"];
  needsDecision: SeriesSummary[];
  possibleDuplicates: PossibleDuplicate[];
  series: SeriesSummary[];
}

function monthOf(tx: Tx): string {
  return formatPeriod(tx.competenceMonth, tx.competenceYear);
}

function indexOf(tx: Tx): number {
  return periodIndex(competenceOf(tx));
}

function commonAmount(values: number[], preferred: number): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = preferred;
  for (const [value, count] of counts)
    if (count > (counts.get(best) ?? 0)) best = value;
  return best;
}

function referenceOf(txs: Tx[], current: Period, isActive: boolean): Tx {
  const now = periodIndex(current);
  const last = txs[txs.length - 1];
  if (!isActive) return last;
  return (
    txs.find((tx) => indexOf(tx) === now) ??
    txs.find((tx) => tx.status === "pending" && indexOf(tx) > now) ??
    last
  );
}

async function migrateSeries(
  ctx: MutationCtx,
  groupId: string,
  txs: Tx[],
  dryRun: boolean,
): Promise<SeriesSummary> {
  const { month, year } = partsInSaoPaulo(Date.now());
  const current = { month, year };
  const first = txs[0];
  const last = txs[txs.length - 1];
  const isActive = indexOf(last) >= periodIndex(current);
  const endsBeforeHorizon =
    isActive &&
    indexOf(last) < periodIndex(addMonths(current, MONTHS_AHEAD - 1));
  const reference = referenceOf(txs, current, isActive);
  const future = isActive
    ? txs.filter(
        (tx) => tx.status === "pending" && indexOf(tx) > indexOf(reference),
      )
    : [];
  const usual = commonAmount(
    [reference, ...future].map((tx) => tx.amountCents),
    reference.amountCents,
  );
  const override = future.find((tx) => tx.amountCents !== usual) ?? null;
  const present = new Set(txs.map(indexOf));
  const missing: Period[] = [];
  for (
    let period = competenceOf(first);
    periodIndex(period) < indexOf(last);
    period = addMonths(period, 1)
  )
    if (!present.has(periodIndex(period))) missing.push(period);
  const repeated = txs.filter(
    (tx, i) => i > 0 && indexOf(tx) === indexOf(txs[i - 1]),
  );
  const { day: dueDay } = partsInSaoPaulo(reference.date);
  const status = isActive ? "active" : "cancelled";

  if (!dryRun) {
    const now = Date.now();
    const hasEnd = !isActive || endsBeforeHorizon;
    const ruleId = await ctx.db.insert("recurringRules", {
      userId: reference.userId,
      type: reference.type,
      name: reference.name,
      description: reference.description,
      amountCents: reference.amountCents,
      categoryId: reference.categoryId,
      contactId: reference.contactId,
      creditCardId: reference.creditCardId,
      isSubscription: reference.isSubscription ?? false,
      includeInStats: reference.includeInStats,
      dueDay,
      startMonth: first.competenceMonth,
      startYear: first.competenceYear,
      endMonth: hasEnd ? last.competenceMonth : undefined,
      endYear: hasEnd ? last.competenceYear : undefined,
      status,
      legacyGroupId: groupId,
      createdAt: now,
      updatedAt: now,
    });
    for (const tx of txs)
      await ctx.db.patch(tx._id, {
        recurringRuleId: ruleId,
        ...(tx._id === override?._id ? { isRuleOverride: true } : {}),
      });
    for (const period of missing)
      await ctx.db.insert("recurringRuleChanges", {
        userId: reference.userId,
        ruleId,
        field: SKIPPED_MONTH,
        fromMonth: period.month,
        fromYear: period.year,
        createdAt: now,
      });
  }

  return {
    groupId,
    userId: reference.userId,
    name: reference.name,
    type: reference.type,
    status,
    amount: reference.amountCents / 100,
    dueDay,
    firstMonth: monthOf(first),
    lastMonth: monthOf(last),
    endsBeforeHorizon,
    months: [...new Set(txs.map(monthOf))],
    missingMonths: missing.map((p) => formatPeriod(p.month, p.year)),
    repeatedMonths: [...new Set(repeated.map(monthOf))],
    overrideMonth: override ? monthOf(override) : null,
    otherAmounts: future
      .filter(
        (tx) =>
          tx._id !== override?._id && tx.amountCents !== reference.amountCents,
      )
      .map((tx) => ({ month: monthOf(tx), amount: tx.amountCents / 100 })),
  };
}

export const migrateBatch = internalMutation({
  args: {
    dryRun: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
    batchSize: v.optional(v.number()),
  },
  handler: async (ctx, args): Promise<BatchResult> => {
    const dryRun = args.dryRun ?? true;
    const result: BatchResult = {
      dryRun,
      series: [],
      alreadyMigrated: 0,
      ignored: [],
      cursor: null,
    };
    let after = args.cursor ?? "";
    for (let i = 0; i < (args.batchSize ?? SERIES_PER_BATCH); i++) {
      const next = await ctx.db
        .query("transactions")
        .withIndex("by_recurring_group", (q) =>
          q.gt("recurringGroupId", after),
        )
        .first();
      const groupId = next?.recurringGroupId;
      if (!groupId) return result;
      after = groupId;

      const txs = await ctx.db
        .query("transactions")
        .withIndex("by_recurring_group", (q) =>
          q.eq("recurringGroupId", groupId),
        )
        .take(MAX_SERIES_MONTHS);
      const migrated = await ctx.db
        .query("recurringRules")
        .withIndex("by_legacy_group", (q) => q.eq("legacyGroupId", groupId))
        .first();
      if (migrated || txs.some((tx) => tx.recurringRuleId)) {
        result.alreadyMigrated++;
        continue;
      }
      if (txs.some((tx) => tx.userId !== txs[0].userId)) {
        result.ignored.push({ groupId, reason: "Série com mais de um dono" });
        continue;
      }
      txs.sort((a, b) => indexOf(a) - indexOf(b));
      result.series.push(await migrateSeries(ctx, groupId, txs, dryRun));
    }
    result.cursor = after;
    return result;
  },
});

function findDuplicates(series: SeriesSummary[]): PossibleDuplicate[] {
  const found: PossibleDuplicate[] = [];
  series.forEach((a, i) => {
    for (const b of series.slice(i + 1)) {
      if (
        a.userId !== b.userId ||
        a.type !== b.type ||
        normalizeText(a.name) !== normalizeText(b.name)
      )
        continue;
      const months = a.months.filter((month) => b.months.includes(month));
      if (months.length > 0)
        found.push({
          names: [a.name, b.name],
          groupIds: [a.groupId, b.groupId],
          months,
        });
    }
  });
  return found;
}

export const migrateAll = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args): Promise<MigrationReport> => {
    const dryRun = args.dryRun ?? true;
    const series: SeriesSummary[] = [];
    const ignored: BatchResult["ignored"] = [];
    let alreadyMigrated = 0;
    let cursor: string | null = null;
    do {
      const batch: BatchResult = await ctx.runMutation(
        internal.recurringMigration.migrateBatch,
        { dryRun, cursor },
      );
      series.push(...batch.series);
      ignored.push(...batch.ignored);
      alreadyMigrated += batch.alreadyMigrated;
      cursor = batch.cursor;
    } while (cursor !== null);
    return {
      dryRun,
      total: series.length,
      active: series.filter((s) => s.status === "active").length,
      cancelled: series.filter((s) => s.status === "cancelled").length,
      alreadyMigrated,
      ignored,
      needsDecision: series.filter((s) => s.endsBeforeHorizon),
      possibleDuplicates: findDuplicates(series),
      series,
    };
  },
});
