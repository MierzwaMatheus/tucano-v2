import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type DatabaseReader,
  type MutationCtx,
} from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { asToolError } from "../lib/mcpHelpers";
import { requireUserId } from "../lib/ownership";
import { DEFAULT_RESERVE_MONTHS, reserveTargetCents } from "../lib/patrimonio";
import { localParts } from "./gameClock";
import { ensureReserveForUser } from "./pots";
import type { PatrimonioSettingsView } from "./types";

const AVG_MONTHS = 3;
const MAX_RESERVE_MONTHS = 24;

export interface PatrimonioSettings {
  funBudgetCents: number;
  scrollMaxCents: number;
  reserveMonths: number;
  essentialMonthlyCents: number;
}

export async function getSettingsFor(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<PatrimonioSettings> {
  const row = await db
    .query("patrimonioSettings")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  return {
    funBudgetCents: row?.funBudgetCents ?? 0,
    scrollMaxCents: row?.scrollMaxCents ?? 0,
    reserveMonths: row?.reserveMonths ?? DEFAULT_RESERVE_MONTHS,
    essentialMonthlyCents: row?.essentialMonthlyCents ?? 0,
  };
}

export async function avgMonthlySpendCentsFor(
  db: DatabaseReader,
  userId: Id<"users">,
  nowMs: number,
): Promise<number> {
  const now = localParts(nowMs);
  let total = 0;
  let months = 0;
  for (let back = 1; back <= AVG_MONTHS; back++) {
    const d = new Date(Date.UTC(now.year, now.month - 1 - back, 1));
    const year = d.getUTCFullYear();
    const month = d.getUTCMonth() + 1;
    const rows = await db
      .query("transactions")
      .withIndex("by_user_type_period", (q) =>
        q
          .eq("userId", userId)
          .eq("type", "expense")
          .eq("competenceYear", year)
          .eq("competenceMonth", month),
      )
      .collect();
    const spent = rows
      .filter((r) => r.includeInStats)
      .reduce((sum, r) => sum + r.amountCents, 0);
    if (spent > 0) {
      total += spent;
      months++;
    }
  }
  return months > 0 ? Math.round(total / months) : 0;
}

export async function settingsViewFor(
  db: DatabaseReader,
  userId: Id<"users">,
  nowMs: number,
): Promise<PatrimonioSettingsView> {
  const settings = await getSettingsFor(db, userId);
  const avgMonthlySpendCents = await avgMonthlySpendCentsFor(db, userId, nowMs);
  const useEssential = settings.essentialMonthlyCents > 0;
  return {
    ...settings,
    avgMonthlySpendCents,
    reserveBasis: useEssential ? "essential" : "average",
    reserveTargetCents: reserveTargetCents(
      useEssential ? settings.essentialMonthlyCents : avgMonthlySpendCents,
      settings.reserveMonths,
    ),
  };
}

const settingsPatch = {
  funBudgetCents: v.optional(v.number()),
  scrollMaxCents: v.optional(v.number()),
  reserveMonths: v.optional(v.number()),
  essentialMonthlyCents: v.optional(v.number()),
};

export async function updateSettingsFor(
  ctx: MutationCtx,
  userId: Id<"users">,
  patch: Partial<PatrimonioSettings>,
  nowMs: number,
): Promise<PatrimonioSettingsView> {
  const current = await getSettingsFor(ctx.db, userId);
  const next = { ...current, ...stripUndefined(patch) };
  if (!Number.isInteger(next.funBudgetCents) || next.funBudgetCents < 0) {
    throw new Error("A verba de diversão precisa ser um valor de zero para cima.");
  }
  if (!Number.isInteger(next.scrollMaxCents) || next.scrollMaxCents < 0) {
    throw new Error("O teto do pergaminho precisa ser um valor de zero para cima.");
  }
  if (next.scrollMaxCents > next.funBudgetCents) {
    throw new Error("O teto do pergaminho não pode passar da verba de diversão do mês.");
  }
  if (
    !Number.isInteger(next.reserveMonths) ||
    next.reserveMonths < 1 ||
    next.reserveMonths > MAX_RESERVE_MONTHS
  ) {
    throw new Error(`Os meses da reserva vão de 1 a ${MAX_RESERVE_MONTHS}.`);
  }
  if (!Number.isInteger(next.essentialMonthlyCents) || next.essentialMonthlyCents < 0) {
    throw new Error("O custo básico do mês precisa ser um valor de zero para cima.");
  }
  const row = await ctx.db
    .query("patrimonioSettings")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  if (row) await ctx.db.patch(row._id, { ...next, updatedAt: nowMs });
  else await ctx.db.insert("patrimonioSettings", { userId, ...next, updatedAt: nowMs });
  await ensureReserveForUser(ctx, userId, nowMs);
  return await settingsViewFor(ctx.db, userId, nowMs);
}

function stripUndefined(patch: Partial<PatrimonioSettings>): Partial<PatrimonioSettings> {
  return Object.fromEntries(
    Object.entries(patch).filter(([, value]) => value !== undefined),
  ) as Partial<PatrimonioSettings>;
}

export const getSettings = query({
  args: {},
  handler: async (ctx): Promise<PatrimonioSettingsView> => {
    const userId = await requireUserId(ctx);
    return await settingsViewFor(ctx.db, userId, Date.now());
  },
});

export const updateSettings = mutation({
  args: settingsPatch,
  handler: async (ctx, args): Promise<PatrimonioSettingsView> => {
    const userId = await requireUserId(ctx);
    return await updateSettingsFor(ctx, userId, args, Date.now());
  },
});

export const getSettingsInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<PatrimonioSettingsView> =>
    await settingsViewFor(ctx.db, userId, Date.now()),
});

export const updateSettingsInternal = internalMutation({
  args: { userId: v.id("users"), ...settingsPatch },
  handler: async (ctx, { userId, ...patch }): Promise<PatrimonioSettingsView> =>
    await asToolError(() => updateSettingsFor(ctx, userId, patch, Date.now())),
});
