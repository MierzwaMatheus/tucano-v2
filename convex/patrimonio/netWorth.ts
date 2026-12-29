import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type DatabaseReader,
  type MutationCtx,
} from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireUserId } from "../lib/ownership";
import { asToolError, parsePeriod, pickOne, toCents } from "../lib/mcpHelpers";
import { netWorth, weekStartFor, type NetWorthInput } from "../lib/patrimonio";
import { groupByCard, outstandingPartialCents, signedCents } from "../invoices";
import { periodIndex } from "../lib/period";
import { awardXp } from "./core";
import type { InvestmentKind, NetWorthView } from "./types";

const HISTORY_MONTHS = 24;
const INVOICE_LOOKBACK_YEARS = 2;

type UserId = Id<"users">;
type DbCtx = { db: DatabaseReader };

const investmentKindValidator = v.union(
  v.literal("checking"),
  v.literal("savings"),
  v.literal("fixed_income"),
  v.literal("variable_income"),
  v.literal("crypto"),
  v.literal("other"),
);
const actionValidator = v.union(
  v.literal("create"),
  v.literal("update"),
  v.literal("deactivate"),
);

function assertBalance(balanceCents: number): void {
  if (!Number.isInteger(balanceCents) || balanceCents < 0) {
    throw new Error("O saldo precisa ser zero ou mais.");
  }
}

function requireName(name: string | undefined): string {
  const trimmed = name?.trim();
  if (!trimmed) throw new Error("Falta o nome.");
  return trimmed;
}

async function cardDebts(
  ctx: DbCtx,
  userId: UserId,
  current: { month: number; year: number },
): Promise<{ openInvoices: number; futureInstallments: number }> {
  const fromYear = current.year - INVOICE_LOOKBACK_YEARS;
  const transactions = await ctx.db
    .query("transactions")
    .withIndex("by_user_period", (q) =>
      q.eq("userId", userId).gte("competenceYear", fromYear),
    )
    .collect();
  const payments = await ctx.db
    .query("invoicePayments")
    .withIndex("by_user_period", (q) => q.eq("userId", userId).gte("year", fromYear))
    .collect();

  const currentIndex = periodIndex(current);
  const debts = new Map<string, { index: number; cents: number }>();
  const add = (index: number, source: string, cents: number) => {
    const key = `${index}:${source}`;
    debts.set(key, { index, cents: (debts.get(key)?.cents ?? 0) + cents });
  };
  for (const t of transactions) {
    if (t.status !== "pending") continue;
    const index = periodIndex({ month: t.competenceMonth, year: t.competenceYear });
    const isInstallment = !!t.installmentGroupId && (t.totalInstallments ?? 1) > 1;
    const counts =
      index <= currentIndex
        ? t.isCredit && (t.type === "expense" || !!t.creditCardId)
        : t.type === "expense" && isInstallment;
    if (counts) add(index, t.creditCardId ?? "none", signedCents(t));
  }
  for (const index of new Set(payments.map(periodIndex)))
    for (const [cardId, cardPayments] of groupByCard(
      payments.filter((p) => periodIndex(p) === index),
    ))
      add(index, cardId, -outstandingPartialCents(cardPayments));

  let openInvoices = 0;
  let futureInstallments = 0;
  for (const { index, cents } of debts.values()) {
    if (index <= currentIndex) openInvoices += Math.max(0, cents);
    else futureInstallments += Math.max(0, cents);
  }
  return { openInvoices, futureInstallments };
}

export async function computeNetWorthParts(
  ctx: DbCtx,
  userId: UserId,
  nowMs: number,
): Promise<NetWorthInput> {
  const { month, year } = parsePeriod(undefined, nowMs);
  const pots = await ctx.db
    .query("savingsPots")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const investments = (
    await ctx.db
      .query("investments")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect()
  ).filter((i) => i.isActive);
  const loans = (
    await ctx.db
      .query("loans")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect()
  ).filter((l) => l.isActive);
  const { openInvoices, futureInstallments } = await cardDebts(ctx, userId, {
    month,
    year,
  });

  return {
    pots: pots
      .filter((p) => p.status !== "archived")
      .reduce((sum, p) => sum + p.balanceCents, 0),
    investments: investments
      .filter((i) => i.kind !== "checking")
      .reduce((sum, i) => sum + i.balanceCents, 0),
    checking: investments
      .filter((i) => i.kind === "checking")
      .reduce((sum, i) => sum + i.balanceCents, 0),
    openInvoices,
    futureInstallments,
    loans: loans.reduce((sum, l) => sum + l.balanceCents, 0),
  };
}

export async function getNetWorthForUser(
  ctx: DbCtx,
  userId: UserId,
  nowMs: number,
): Promise<NetWorthView> {
  const parts = await computeNetWorthParts(ctx, userId, nowMs);
  const totals = netWorth(parts);
  const investments = (
    await ctx.db
      .query("investments")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect()
  ).filter((i) => i.isActive);
  const loans = (
    await ctx.db
      .query("loans")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect()
  ).filter((l) => l.isActive);
  const snapshots = await ctx.db
    .query("netWorthSnapshots")
    .withIndex("by_user_month", (q) => q.eq("userId", userId))
    .order("desc")
    .take(HISTORY_MONTHS);
  return {
    assetsCents: totals.assets,
    debtsCents: totals.debts,
    netCents: totals.net,
    breakdown: {
      potsCents: parts.pots,
      investmentsCents: parts.investments,
      checkingCents: parts.checking,
      openInvoicesCents: parts.openInvoices,
      futureInstallmentsCents: parts.futureInstallments,
      loansCents: parts.loans,
    },
    investments: investments.map((i) => ({
      id: i._id,
      name: i.name,
      kind: i.kind,
      institution: i.institution ?? null,
      balanceCents: i.balanceCents,
      updatedAt: i.updatedAt,
    })),
    loans: loans.map((l) => ({
      id: l._id,
      name: l.name,
      lender: l.lender ?? null,
      balanceCents: l.balanceCents,
      monthlyPaymentCents: l.monthlyPaymentCents ?? null,
      remainingInstallments: l.remainingInstallments ?? null,
    })),
    history: snapshots
      .reverse()
      .map((s) => ({ year: s.year, month: s.month, netCents: s.netCents })),
  };
}

export interface ManageInvestmentInput {
  action: "create" | "update" | "deactivate";
  id?: Id<"investments">;
  name?: string;
  kind?: InvestmentKind;
  institution?: string;
  balanceCents?: number;
}

async function ownedInvestment(ctx: DbCtx, userId: UserId, id: Id<"investments">) {
  const doc = await ctx.db.get(id);
  if (!doc || doc.userId !== userId) throw new Error("Investimento não encontrado.");
  return doc;
}

async function ownedLoan(ctx: DbCtx, userId: UserId, id: Id<"loans">) {
  const doc = await ctx.db.get(id);
  if (!doc || doc.userId !== userId) throw new Error("Empréstimo não encontrado.");
  return doc;
}

export async function manageInvestmentForUser(
  ctx: MutationCtx,
  userId: UserId,
  input: ManageInvestmentInput,
  nowMs: number,
): Promise<{ id: Id<"investments"> }> {
  if (input.action === "create") {
    const name = requireName(input.name);
    if (!input.kind) throw new Error("Falta o tipo do investimento.");
    assertBalance(input.balanceCents ?? 0);
    const institution = input.institution?.trim();
    const id = await ctx.db.insert("investments", {
      userId,
      name,
      kind: input.kind,
      ...(institution ? { institution } : {}),
      balanceCents: input.balanceCents ?? 0,
      isActive: true,
      createdAt: nowMs,
      updatedAt: nowMs,
    });
    return { id };
  }
  if (!input.id) throw new Error("Diga qual investimento.");
  const doc = await ownedInvestment(ctx, userId, input.id);
  if (input.action === "deactivate") {
    await ctx.db.patch(doc._id, { isActive: false, updatedAt: nowMs });
    return { id: doc._id };
  }
  const patch: Partial<Doc<"investments">> = { updatedAt: nowMs };
  if (input.name !== undefined) patch.name = requireName(input.name);
  if (input.kind !== undefined) patch.kind = input.kind;
  if (input.institution !== undefined) patch.institution = input.institution.trim() || undefined;
  if (input.balanceCents !== undefined) {
    assertBalance(input.balanceCents);
    patch.balanceCents = input.balanceCents;
  }
  await ctx.db.patch(doc._id, patch);
  return { id: doc._id };
}

export interface ManageLoanInput {
  action: "create" | "update" | "deactivate";
  id?: Id<"loans">;
  name?: string;
  lender?: string;
  balanceCents?: number;
  monthlyPaymentCents?: number;
  remainingInstallments?: number;
}

function assertInstallments(n: number): void {
  if (!Number.isInteger(n) || n < 0) throw new Error("As parcelas restantes precisam ser zero ou mais.");
}

export async function manageLoanForUser(
  ctx: MutationCtx,
  userId: UserId,
  input: ManageLoanInput,
  nowMs: number,
): Promise<{ id: Id<"loans"> }> {
  if (input.action === "create") {
    const name = requireName(input.name);
    assertBalance(input.balanceCents ?? 0);
    if (input.monthlyPaymentCents !== undefined) assertBalance(input.monthlyPaymentCents);
    if (input.remainingInstallments !== undefined) assertInstallments(input.remainingInstallments);
    const lender = input.lender?.trim();
    const id = await ctx.db.insert("loans", {
      userId,
      name,
      ...(lender ? { lender } : {}),
      balanceCents: input.balanceCents ?? 0,
      ...(input.monthlyPaymentCents !== undefined
        ? { monthlyPaymentCents: input.monthlyPaymentCents }
        : {}),
      ...(input.remainingInstallments !== undefined
        ? { remainingInstallments: input.remainingInstallments }
        : {}),
      isActive: true,
      createdAt: nowMs,
      updatedAt: nowMs,
    });
    return { id };
  }
  if (!input.id) throw new Error("Diga qual empréstimo.");
  const doc = await ownedLoan(ctx, userId, input.id);
  if (input.action === "deactivate") {
    await ctx.db.patch(doc._id, { isActive: false, updatedAt: nowMs });
    return { id: doc._id };
  }
  const patch: Partial<Doc<"loans">> = { updatedAt: nowMs };
  if (input.name !== undefined) patch.name = requireName(input.name);
  if (input.lender !== undefined) patch.lender = input.lender.trim() || undefined;
  if (input.balanceCents !== undefined) {
    assertBalance(input.balanceCents);
    patch.balanceCents = input.balanceCents;
  }
  if (input.monthlyPaymentCents !== undefined) {
    assertBalance(input.monthlyPaymentCents);
    patch.monthlyPaymentCents = input.monthlyPaymentCents;
  }
  if (input.remainingInstallments !== undefined) {
    assertInstallments(input.remainingInstallments);
    patch.remainingInstallments = input.remainingInstallments;
  }
  await ctx.db.patch(doc._id, patch);
  return { id: doc._id };
}

export interface UpdateBalancesInput {
  investments: { id: Id<"investments">; balanceCents: number }[];
  loans: { id: Id<"loans">; balanceCents: number }[];
}

export async function updateBalancesForUser(
  ctx: MutationCtx,
  userId: UserId,
  input: UpdateBalancesInput,
  nowMs: number,
) {
  if (input.investments.length + input.loans.length === 0) {
    throw new Error("Nenhum saldo para atualizar.");
  }
  for (const item of [...input.investments, ...input.loans]) assertBalance(item.balanceCents);
  const investments = [];
  for (const item of input.investments) {
    investments.push({ doc: await ownedInvestment(ctx, userId, item.id), item });
  }
  const loans = [];
  for (const item of input.loans) {
    loans.push({ doc: await ownedLoan(ctx, userId, item.id), item });
  }
  for (const { doc, item } of [...investments, ...loans]) {
    await ctx.db.patch(doc._id, { balanceCents: item.balanceCents, updatedAt: nowMs });
  }
  const xp = await awardXp(ctx, userId, "balances_updated", `balances:${weekStartFor(nowMs)}`);
  return { updated: investments.length + loans.length, xpAwarded: xp.awarded };
}

export async function takeSnapshotForUser(
  ctx: MutationCtx,
  userId: UserId,
  nowMs: number,
): Promise<boolean> {
  const { month: curMonth, year: curYear } = parsePeriod(undefined, nowMs);
  const prev = new Date(Date.UTC(curYear, curMonth - 2, 1));
  const year = prev.getUTCFullYear();
  const month = prev.getUTCMonth() + 1;
  const existing = await ctx.db
    .query("netWorthSnapshots")
    .withIndex("by_user_month", (q) =>
      q.eq("userId", userId).eq("year", year).eq("month", month),
    )
    .first();
  if (existing) return false;
  const parts = await computeNetWorthParts(ctx, userId, nowMs);
  const totals = netWorth(parts);
  await ctx.db.insert("netWorthSnapshots", {
    userId,
    year,
    month,
    potsCents: parts.pots,
    investmentsCents: parts.investments,
    checkingCents: parts.checking,
    openInvoicesCents: parts.openInvoices,
    futureInstallmentsCents: parts.futureInstallments,
    loansCents: parts.loans,
    assetsCents: totals.assets,
    debtsCents: totals.debts,
    netCents: totals.net,
    createdAt: nowMs,
  });
  return true;
}

export const getNetWorth = query({
  args: {},
  handler: async (ctx): Promise<NetWorthView> => {
    const userId = await requireUserId(ctx);
    return await getNetWorthForUser(ctx, userId, Date.now());
  },
});

export const manageInvestment = mutation({
  args: {
    action: actionValidator,
    id: v.optional(v.id("investments")),
    name: v.optional(v.string()),
    kind: v.optional(investmentKindValidator),
    institution: v.optional(v.string()),
    balanceCents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await manageInvestmentForUser(ctx, userId, args, Date.now());
  },
});

export const manageLoan = mutation({
  args: {
    action: actionValidator,
    id: v.optional(v.id("loans")),
    name: v.optional(v.string()),
    lender: v.optional(v.string()),
    balanceCents: v.optional(v.number()),
    monthlyPaymentCents: v.optional(v.number()),
    remainingInstallments: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await manageLoanForUser(ctx, userId, args, Date.now());
  },
});

export const updateBalances = mutation({
  args: {
    investments: v.array(v.object({ id: v.id("investments"), balanceCents: v.number() })),
    loans: v.array(v.object({ id: v.id("loans"), balanceCents: v.number() })),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await updateBalancesForUser(ctx, userId, args, Date.now());
  },
});

export const takeMonthlySnapshot = internalMutation({
  args: { nowMs: v.number() },
  handler: async (ctx, args) => {
    const users = new Set<UserId>();
    for (const row of await ctx.db.query("savingsPots").withIndex("by_user").collect()) users.add(row.userId);
    for (const row of await ctx.db.query("investments").withIndex("by_user").collect()) users.add(row.userId);
    for (const row of await ctx.db.query("loans").withIndex("by_user").collect()) users.add(row.userId);
    let created = 0;
    for (const userId of users) {
      if (await takeSnapshotForUser(ctx, userId, args.nowMs)) created++;
    }
    return { created };
  },
});

export const mcpGetNetWorth = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => getNetWorthForUser(ctx, args.userId, Date.now()),
});

async function resolveInvestment(ctx: DbCtx, userId: UserId, ref: string) {
  const all = (
    await ctx.db
      .query("investments")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect()
  ).filter((i) => i.isActive);
  return pickOne(all, ref, "Investimento", (i) => i.name);
}

async function resolveLoan(ctx: DbCtx, userId: UserId, ref: string) {
  const all = (
    await ctx.db
      .query("loans")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .collect()
  ).filter((l) => l.isActive);
  return pickOne(all, ref, "Empréstimo", (l) => l.name);
}

export const mcpManageInvestment = internalMutation({
  args: {
    userId: v.id("users"),
    action: actionValidator,
    investment: v.optional(v.string()),
    name: v.optional(v.string()),
    kind: v.optional(investmentKindValidator),
    institution: v.optional(v.string()),
    balance: v.optional(v.number()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const id = args.investment
        ? (await resolveInvestment(ctx, args.userId, args.investment))._id
        : undefined;
      const result = await manageInvestmentForUser(
        ctx,
        args.userId,
        {
          action: args.action,
          id,
          name: args.name,
          kind: args.kind,
          institution: args.institution,
          balanceCents: args.balance === undefined ? undefined : toCents(args.balance, "Saldo"),
        },
        Date.now(),
      );
      return { ...result, action: args.action };
    }),
});

export const mcpManageLoan = internalMutation({
  args: {
    userId: v.id("users"),
    action: actionValidator,
    loan: v.optional(v.string()),
    name: v.optional(v.string()),
    lender: v.optional(v.string()),
    balance: v.optional(v.number()),
    monthlyPayment: v.optional(v.number()),
    remainingInstallments: v.optional(v.number()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const id = args.loan ? (await resolveLoan(ctx, args.userId, args.loan))._id : undefined;
      const result = await manageLoanForUser(
        ctx,
        args.userId,
        {
          action: args.action,
          id,
          name: args.name,
          lender: args.lender,
          balanceCents: args.balance === undefined ? undefined : toCents(args.balance, "Saldo"),
          monthlyPaymentCents:
            args.monthlyPayment === undefined ? undefined : toCents(args.monthlyPayment, "Parcela"),
          remainingInstallments: args.remainingInstallments,
        },
        Date.now(),
      );
      return { ...result, action: args.action };
    }),
});

export const mcpUpdateBalances = internalMutation({
  args: {
    userId: v.id("users"),
    investments: v.optional(v.array(v.object({ investment: v.string(), balance: v.number() }))),
    loans: v.optional(v.array(v.object({ loan: v.string(), balance: v.number() }))),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const investments = [];
      for (const item of args.investments ?? []) {
        investments.push({
          id: (await resolveInvestment(ctx, args.userId, item.investment))._id,
          balanceCents: toCents(item.balance, "Saldo"),
        });
      }
      const loans = [];
      for (const item of args.loans ?? []) {
        loans.push({
          id: (await resolveLoan(ctx, args.userId, item.loan))._id,
          balanceCents: toCents(item.balance, "Saldo"),
        });
      }
      return await updateBalancesForUser(ctx, args.userId, { investments, loans }, Date.now());
    }),
});
