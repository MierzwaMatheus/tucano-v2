import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { addXp, levelFor, xpFor, type XpAction } from "../lib/patrimonio";

export interface XpAward {
  awarded: number;
  xp: number;
  level: number;
  leveledUp: boolean;
}

export async function awardXp(
  ctx: MutationCtx,
  userId: Id<"users">,
  action: XpAction,
  refId: string,
): Promise<XpAward> {
  const hero = await ctx.db
    .query("heroProgress")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const currentXp = hero?.xp ?? 0;
  const currentLevel = levelFor(currentXp).level;
  const existing = await ctx.db
    .query("xpEvents")
    .withIndex("by_user_ref", (q) => q.eq("userId", userId).eq("refId", refId))
    .first();
  if (existing) return { awarded: 0, xp: currentXp, level: currentLevel, leveledUp: false };

  const now = Date.now();
  const delta = xpFor(action);
  const xp = addXp(currentXp, delta);
  const level = levelFor(xp).level;
  await ctx.db.insert("xpEvents", { userId, action, xp: delta, refId, createdAt: now });
  if (hero) await ctx.db.patch(hero._id, { xp, level, updatedAt: now });
  else await ctx.db.insert("heroProgress", { userId, xp, level, updatedAt: now });
  return { awarded: delta, xp, level, leveledUp: level > currentLevel };
}

export async function confirmPotMovement(
  ctx: MutationCtx,
  userId: Id<"users">,
  movementId: Id<"potMovements">,
  nowMs: number,
) {
  const movement = await ctx.db.get(movementId);
  if (!movement || movement.userId !== userId) throw new Error("Movimento não encontrado.");
  if (movement.status === "confirmed" || movement.status === "cancelled") {
    throw new Error("Esse movimento já foi resolvido.");
  }
  const pot = await ctx.db.get(movement.potId);
  if (!pot || pot.userId !== userId) throw new Error("Pote não encontrado.");

  const delta = movement.type === "deposit" ? movement.amountCents : -movement.amountCents;
  const balanceCents = pot.balanceCents + delta;
  if (balanceCents < 0) throw new Error("O pote não tem saldo para essa retirada.");

  const reachedTarget =
    movement.type === "deposit" && pot.targetCents > 0 && balanceCents >= pot.targetCents;
  const completesGoal = reachedTarget && pot.kind === "goal" && pot.status === "active";
  await ctx.db.patch(pot._id, {
    balanceCents,
    builtMaxCents: Math.max(pot.builtMaxCents, balanceCents),
    updatedAt: nowMs,
    ...(completesGoal ? { status: "completed" as const, completedAt: nowMs } : {}),
  });
  await ctx.db.patch(movementId, { status: "confirmed", confirmedAt: nowMs });
  if (reachedTarget) {
    await awardXp(
      ctx,
      userId,
      pot.kind === "goal" ? "goal_completed" : "reserve_completed",
      `${pot.kind === "goal" ? "goal" : "reserve"}:${pot._id}`,
    );
  }
  return {
    potId: pot._id,
    balanceCents,
    type: movement.type,
    amountCents: movement.amountCents,
    completed: reachedTarget,
  };
}
