import { v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
} from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type { DatabaseReader } from "../_generated/server";
import { requireUserId } from "../lib/ownership";
import { asToolError, parsePeriod, pickOne, toCents } from "../lib/mcpHelpers";
import {
  DEFAULT_RESERVE_MONTHS,
  nextPotInQueue,
  releaseAtFor,
  reserveTargetCents,
} from "../lib/patrimonio";
import { awardXp, confirmPotMovement } from "./core";
import type { PotMovementView, PotView } from "./types";

const RESERVE_NAME = "Reserva de emergência";
const SPEND_MONTHS = 3;

type UserId = Id<"users">;
type PotDoc = Doc<"savingsPots">;
type DbCtx = { db: DatabaseReader };

export function assertCents(amountCents: number, label = "O valor"): void {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new Error(`${label} precisa ser maior que zero.`);
  }
}

function previousMonth(month: number, year: number, offset: number) {
  const d = new Date(Date.UTC(year, month - 1 - offset, 1));
  return { month: d.getUTCMonth() + 1, year: d.getUTCFullYear() };
}

export async function averageMonthlySpendCents(
  ctx: DbCtx,
  userId: UserId,
  nowMs: number,
): Promise<number> {
  const { month, year } = parsePeriod(undefined, nowMs);
  let total = 0;
  let monthsWithData = 0;
  for (let i = 1; i <= SPEND_MONTHS; i++) {
    const p = previousMonth(month, year, i);
    const txs = await ctx.db
      .query("transactions")
      .withIndex("by_user_type_period", (q) =>
        q
          .eq("userId", userId)
          .eq("type", "expense")
          .eq("competenceYear", p.year)
          .eq("competenceMonth", p.month),
      )
      .collect();
    const sum = txs
      .filter((t) => t.includeInStats)
      .reduce((acc, t) => acc + t.amountCents, 0);
    if (sum > 0) {
      total += sum;
      monthsWithData++;
    }
  }
  return monthsWithData === 0 ? 0 : Math.round(total / monthsWithData);
}

export async function reserveTargetForUser(
  ctx: DbCtx,
  userId: UserId,
  nowMs: number,
): Promise<number> {
  const settings = await ctx.db
    .query("patrimonioSettings")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const months = settings?.reserveMonths ?? DEFAULT_RESERVE_MONTHS;
  const essential = settings?.essentialMonthlyCents ?? 0;
  if (essential > 0) return reserveTargetCents(essential, months);
  const avg = await averageMonthlySpendCents(ctx, userId, nowMs);
  return reserveTargetCents(avg, months);
}

async function userPots(ctx: DbCtx, userId: UserId): Promise<PotDoc[]> {
  return await ctx.db
    .query("savingsPots")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
}

export async function ensureReserveForUser(
  ctx: MutationCtx,
  userId: UserId,
  nowMs: number,
): Promise<Id<"savingsPots">> {
  const target = await reserveTargetForUser(ctx, userId, nowMs);
  const existing = await ctx.db
    .query("savingsPots")
    .withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", "emergency"))
    .first();
  if (existing) {
    if (target > 0 && existing.targetCents !== target) {
      await ctx.db.patch(existing._id, { targetCents: target, updatedAt: nowMs });
    }
    return existing._id;
  }
  return await ctx.db.insert("savingsPots", {
    userId,
    name: RESERVE_NAME,
    kind: "emergency",
    status: "active",
    targetCents: target,
    balanceCents: 0,
    builtMaxCents: 0,
    createdAt: nowMs,
    updatedAt: nowMs,
  });
}

function movementView(m: Doc<"potMovements">): PotMovementView {
  return {
    id: m._id,
    type: m.type,
    amountCents: m.amountCents,
    status: m.status,
    reason: m.reason ?? null,
    wishId: m.wishId ?? null,
    releaseAt: m.releaseAt ?? null,
    confirmedAt: m.confirmedAt ?? null,
    createdAt: m.createdAt,
  };
}

const ORDER: Record<PotDoc["status"], number> = { active: 0, queued: 1, completed: 2, archived: 3 };

export async function listPotsForUser(
  ctx: DbCtx,
  userId: UserId,
  nowMs: number,
): Promise<PotView[]> {
  const reserveTarget = await reserveTargetForUser(ctx, userId, nowMs);
  const pots = (await userPots(ctx, userId))
    .filter((p) => p.status !== "archived")
    .map((p) => ({
      ...p,
      targetCents: p.kind === "emergency" && reserveTarget > 0 ? reserveTarget : p.targetCents,
    }));
  const next = nextPotInQueue(pots);
  pots.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "emergency" ? -1 : 1;
    return ORDER[a.status] - ORDER[b.status] || a.createdAt - b.createdAt;
  });
  const views: PotView[] = [];
  for (const p of pots) {
    const movements = await ctx.db
      .query("potMovements")
      .withIndex("by_pot", (q) => q.eq("potId", p._id))
      .collect();
    views.push({
      id: p._id,
      name: p.name,
      kind: p.kind,
      status: p.status,
      targetCents: p.targetCents,
      balanceCents: p.balanceCents,
      builtMaxCents: p.builtMaxCents,
      progressPct:
        p.targetCents > 0
          ? Math.min(100, Math.floor((p.balanceCents * 100) / p.targetCents))
          : 0,
      isNextInQueue: next?._id === p._id,
      instantWithdrawal: p.status === "completed",
      pendingMovements: movements
        .filter((m) => m.status === "waiting" || m.status === "suggested")
        .sort((a, b) => a.createdAt - b.createdAt)
        .map(movementView),
      completedAt: p.completedAt ?? null,
    });
  }
  return views;
}

async function ownedPot(ctx: DbCtx, userId: UserId, potId: Id<"savingsPots">): Promise<PotDoc> {
  const pot = await ctx.db.get(potId);
  if (!pot || pot.userId !== userId) throw new Error("Pote não encontrado.");
  return pot;
}

export interface ManagePotInput {
  action: "create" | "update" | "archive";
  potId?: Id<"savingsPots">;
  name?: string;
  targetCents?: number;
}

export async function managePotForUser(
  ctx: MutationCtx,
  userId: UserId,
  input: ManagePotInput,
  nowMs: number,
): Promise<{ potId: Id<"savingsPots"> }> {
  if (input.action === "create") {
    const name = input.name?.trim();
    if (!name) throw new Error("A meta precisa de um nome.");
    assertCents(input.targetCents ?? 0, "O alvo da meta");
    const hasActive = (await userPots(ctx, userId)).some(
      (p) => p.kind === "goal" && p.status === "active",
    );
    const potId = await ctx.db.insert("savingsPots", {
      userId,
      name,
      kind: "goal",
      status: hasActive ? "queued" : "active",
      targetCents: input.targetCents as number,
      balanceCents: 0,
      builtMaxCents: 0,
      createdAt: nowMs,
      updatedAt: nowMs,
    });
    return { potId };
  }
  if (!input.potId) throw new Error("Diga qual pote.");
  const pot = await ownedPot(ctx, userId, input.potId);
  if (input.action === "update") {
    const patch: Partial<PotDoc> = { updatedAt: nowMs };
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw new Error("O nome não pode ficar vazio.");
      patch.name = name;
    }
    if (input.targetCents !== undefined) {
      if (pot.kind === "emergency") {
        throw new Error("O alvo da reserva é calculado pelo seu gasto médio mensal.");
      }
      assertCents(input.targetCents, "O alvo da meta");
      patch.targetCents = input.targetCents;
    }
    await ctx.db.patch(pot._id, patch);
    return { potId: pot._id };
  }
  if (pot.kind === "emergency") throw new Error("A reserva de emergência não pode ser arquivada.");
  if (pot.balanceCents > 0) {
    throw new Error("Esse pote ainda tem saldo. Retire o valor antes de arquivar.");
  }
  await ctx.db.patch(pot._id, { status: "archived", updatedAt: nowMs });
  if (pot.status === "active") {
    const next = (await userPots(ctx, userId))
      .filter((p) => p.kind === "goal" && p.status === "queued")
      .sort((a, b) => a.createdAt - b.createdAt)[0];
    if (next) await ctx.db.patch(next._id, { status: "active", updatedAt: nowMs });
  }
  return { potId: pot._id };
}

export async function setActiveGoalForUser(
  ctx: MutationCtx,
  userId: UserId,
  potId: Id<"savingsPots">,
  nowMs: number,
): Promise<{ potId: Id<"savingsPots"> }> {
  const pot = await ownedPot(ctx, userId, potId);
  if (pot.kind !== "goal") throw new Error("Só uma meta pode ser a ativa.");
  if (pot.status === "completed" || pot.status === "archived") {
    throw new Error("Essa meta já foi concluída ou arquivada.");
  }
  for (const other of await userPots(ctx, userId)) {
    if (other.kind === "goal" && other.status === "active" && other._id !== pot._id) {
      await ctx.db.patch(other._id, { status: "queued", updatedAt: nowMs });
    }
  }
  if (pot.status !== "active") await ctx.db.patch(pot._id, { status: "active", updatedAt: nowMs });
  return { potId: pot._id };
}

export async function addDepositForUser(
  ctx: MutationCtx,
  userId: UserId,
  input: { potId: Id<"savingsPots">; amountCents: number },
  nowMs: number,
) {
  assertCents(input.amountCents);
  const pot = await ownedPot(ctx, userId, input.potId);
  if (pot.status === "archived") throw new Error("Esse pote está arquivado.");
  const movementId = await ctx.db.insert("potMovements", {
    userId,
    potId: pot._id,
    type: "deposit",
    amountCents: input.amountCents,
    status: "suggested",
    source: "manual",
    createdAt: nowMs,
  });
  const result = await confirmPotMovement(ctx, userId, movementId, nowMs);
  const xp = await awardXp(ctx, userId, "transfer_confirmed", `transfer:${movementId}`);
  return {
    movementId,
    potId: pot._id,
    balanceCents: result.balanceCents,
    completed: result.completed,
    xpAwarded: xp.awarded,
  };
}

export type WithdrawalKind = "common" | "emergency";

export async function requestWithdrawalForUser(
  ctx: MutationCtx,
  userId: UserId,
  input: {
    potId: Id<"savingsPots">;
    amountCents: number;
    reason: string;
    kind: WithdrawalKind;
  },
  nowMs: number,
) {
  assertCents(input.amountCents);
  const reason = input.reason.trim();
  if (!reason) throw new Error("Conte o motivo da retirada.");
  const pot = await ownedPot(ctx, userId, input.potId);
  if (pot.status === "archived") throw new Error("Esse pote está arquivado.");
  if (input.amountCents > pot.balanceCents) {
    throw new Error("O pote não tem saldo para essa retirada.");
  }
  const instant = input.kind === "emergency" || pot.status === "completed";
  const movementId = await ctx.db.insert("potMovements", {
    userId,
    potId: pot._id,
    type: "withdrawal",
    amountCents: input.amountCents,
    status: instant ? "suggested" : "waiting",
    source: "manual",
    reason,
    ...(instant ? {} : { releaseAt: releaseAtFor(input.amountCents, nowMs) }),
    createdAt: nowMs,
  });
  if (instant) {
    const result = await confirmPotMovement(ctx, userId, movementId, nowMs);
    return {
      movementId,
      potId: pot._id,
      status: "confirmed" as const,
      releaseAt: null,
      balanceCents: result.balanceCents,
    };
  }
  return {
    movementId,
    potId: pot._id,
    status: "waiting" as const,
    releaseAt: releaseAtFor(input.amountCents, nowMs),
    balanceCents: pot.balanceCents,
  };
}

export async function cancelWithdrawalForUser(
  ctx: MutationCtx,
  userId: UserId,
  movementId: Id<"potMovements">,
) {
  const movement = await ctx.db.get(movementId);
  if (!movement || movement.userId !== userId) throw new Error("Retirada não encontrada.");
  if (movement.type !== "withdrawal" || movement.status !== "waiting") {
    throw new Error("Só dá para cancelar uma retirada que está esperando.");
  }
  await ctx.db.patch(movementId, { status: "cancelled" });
  return { movementId };
}

const kindValidator = v.union(v.literal("common"), v.literal("emergency"));
const actionValidator = v.union(v.literal("create"), v.literal("update"), v.literal("archive"));

export const list = query({
  args: {},
  handler: async (ctx): Promise<PotView[]> => {
    const userId = await requireUserId(ctx);
    return await listPotsForUser(ctx, userId, Date.now());
  },
});

export const ensureReserve = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    return await ensureReserveForUser(ctx, userId, Date.now());
  },
});

export const refreshReserveTarget = mutation({
  args: {},
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    return await ensureReserveForUser(ctx, userId, Date.now());
  },
});

export const managePot = mutation({
  args: {
    action: actionValidator,
    potId: v.optional(v.id("savingsPots")),
    name: v.optional(v.string()),
    targetCents: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await managePotForUser(ctx, userId, args, Date.now());
  },
});

export const setActiveGoal = mutation({
  args: { potId: v.id("savingsPots") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await setActiveGoalForUser(ctx, userId, args.potId, Date.now());
  },
});

export const addDeposit = mutation({
  args: { potId: v.id("savingsPots"), amountCents: v.number() },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await addDepositForUser(ctx, userId, args, Date.now());
  },
});

export const requestWithdrawal = mutation({
  args: {
    potId: v.id("savingsPots"),
    amountCents: v.number(),
    reason: v.string(),
    kind: kindValidator,
  },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await requestWithdrawalForUser(ctx, userId, args, Date.now());
  },
});

export const cancelWithdrawal = mutation({
  args: { movementId: v.id("potMovements") },
  handler: async (ctx, args) => {
    const userId = await requireUserId(ctx);
    return await cancelWithdrawalForUser(ctx, userId, args.movementId);
  },
});

export const releaseDueWithdrawals = internalMutation({
  args: { nowMs: v.number() },
  handler: async (ctx, args) => {
    const due = await ctx.db
      .query("potMovements")
      .withIndex("by_status_release", (q) =>
        q.eq("status", "waiting").lte("releaseAt", args.nowMs),
      )
      .collect();
    const released: { userId: UserId; potName: string; amountCents: number }[] = [];
    for (const m of due) {
      if (m.type !== "withdrawal") continue;
      const pot = await ctx.db.get(m.potId);
      if (!pot || pot.balanceCents < m.amountCents) {
        await ctx.db.patch(m._id, { status: "cancelled" });
        continue;
      }
      await confirmPotMovement(ctx, m.userId, m._id, args.nowMs);
      released.push({ userId: m.userId, potName: pot.name, amountCents: m.amountCents });
    }
    return released;
  },
});

async function resolvePot(
  ctx: DbCtx,
  userId: UserId,
  ref: string,
  onlyGoals = false,
): Promise<PotDoc> {
  const pots = (await userPots(ctx, userId)).filter(
    (p) => p.status !== "archived" && (!onlyGoals || p.kind === "goal"),
  );
  return pickOne(pots, ref, onlyGoals ? "Meta" : "Pote", (p) => p.name);
}

export const mcpList = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => listPotsForUser(ctx, args.userId, Date.now()),
});

export const mcpManagePot = internalMutation({
  args: {
    userId: v.id("users"),
    action: actionValidator,
    pot: v.optional(v.string()),
    name: v.optional(v.string()),
    target: v.optional(v.number()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      if (args.action === "create") await ensureReserveForUser(ctx, args.userId, Date.now());
      const potId = args.pot
        ? (await resolvePot(ctx, args.userId, args.pot))._id
        : undefined;
      if (args.action !== "create" && !potId) throw new Error("Diga qual pote.");
      const result = await managePotForUser(
        ctx,
        args.userId,
        {
          action: args.action,
          potId,
          name: args.name,
          targetCents: args.target === undefined ? undefined : toCents(args.target, "Alvo"),
        },
        Date.now(),
      );
      return { ...result, action: args.action };
    }),
});

export const mcpSetActiveGoal = internalMutation({
  args: { userId: v.id("users"), goal: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const pot = await resolvePot(ctx, args.userId, args.goal, true);
      await setActiveGoalForUser(ctx, args.userId, pot._id, Date.now());
      return { potId: pot._id, name: pot.name, active: true };
    }),
});

export const mcpAddDeposit = internalMutation({
  args: { userId: v.id("users"), pot: v.string(), amount: v.number() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      await ensureReserveForUser(ctx, args.userId, Date.now());
      const pot = await resolvePot(ctx, args.userId, args.pot);
      return await addDepositForUser(
        ctx,
        args.userId,
        { potId: pot._id, amountCents: toCents(args.amount) },
        Date.now(),
      );
    }),
});

export const mcpRequestWithdrawal = internalMutation({
  args: {
    userId: v.id("users"),
    pot: v.string(),
    amount: v.number(),
    reason: v.string(),
    kind: v.optional(kindValidator),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const pot = await resolvePot(ctx, args.userId, args.pot);
      return await requestWithdrawalForUser(
        ctx,
        args.userId,
        {
          potId: pot._id,
          amountCents: toCents(args.amount),
          reason: args.reason,
          kind: args.kind ?? "common",
        },
        Date.now(),
      );
    }),
});

export const mcpCancelWithdrawal = internalMutation({
  args: { userId: v.id("users"), withdrawal: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const waiting = await ctx.db
        .query("potMovements")
        .withIndex("by_user_status", (q) => q.eq("userId", args.userId).eq("status", "waiting"))
        .collect();
      const pots = new Map((await userPots(ctx, args.userId)).map((p) => [p._id as string, p]));
      const label = (m: Doc<"potMovements">) =>
        `${pots.get(m.potId)?.name ?? "Pote"} R$ ${(m.amountCents / 100).toFixed(2)}`;
      const found = pickOne(
        waiting.filter((m) => m.type === "withdrawal"),
        args.withdrawal,
        "Retirada",
        label,
      );
      return await cancelWithdrawalForUser(ctx, args.userId, found._id);
    }),
});
