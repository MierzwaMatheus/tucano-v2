// @ts-nocheck
import { v } from "convex/values";
import { internalMutation } from "../../../convex/_generated/server";

export const markDueWishes = internalMutation({
  args: { nowMs: v.number() },
  handler: async (ctx, { nowMs }) => {
    const rows = await ctx.db
      .query("wishes")
      .withIndex("by_status_release", (q) => q.eq("status", "waiting").lte("releaseAt", nowMs))
      .collect();
    const byUser = new Map();
    for (const w of rows) {
      await ctx.db.patch(w._id, { status: "due" });
      const list = byUser.get(w.userId) ?? [];
      list.push({ id: w._id, name: w.name, amountCents: w.amountCents, trigger: w.trigger, createdAt: w.createdAt });
      byUser.set(w.userId, list);
    }
    return [...byUser].map(([userId, wishes]) => ({ userId, wishes }));
  },
});

export const decideWishForUser = internalMutation({
  args: { userId: v.id("users"), wishId: v.id("wishes"), decision: v.union(v.literal("buy"), v.literal("give_up")) },
  handler: async (ctx, { userId, wishId, decision }) => {
    const wish = await ctx.db.get(wishId);
    if (!wish || wish.userId !== userId) throw new Error("Vontade não encontrada.");
    if (wish.status !== "due" && wish.status !== "waiting") throw new Error("Essa vontade já foi decidida.");
    await ctx.db.patch(wishId, { status: decision === "buy" ? "bought" : "given_up", resolvedAt: 1 });
    if (decision === "buy") return { wishName: wish.name };
    const pot = await ctx.db.query("savingsPots").withIndex("by_user", (q) => q.eq("userId", userId)).first();
    const movementId = await ctx.db.insert("potMovements", {
      userId, potId: pot._id, type: "deposit", amountCents: wish.amountCents,
      status: "suggested", source: "wish", wishId, createdAt: 1,
    });
    return {
      wishName: wish.name, movementId, suggestedCents: wish.amountCents,
      minCents: Math.ceil(wish.amountCents / 10), potName: pot.name,
    };
  },
});

export const confirmTransferForUser = internalMutation({
  args: { userId: v.id("users"), movementId: v.id("potMovements"), amountCents: v.number() },
  handler: async (ctx, { userId, movementId, amountCents }) => {
    const m = await ctx.db.get(movementId);
    if (!m || m.userId !== userId) throw new Error("Transferência não encontrada.");
    await ctx.db.patch(movementId, { status: "confirmed", amountCents, confirmedAt: 1 });
    return { xpAwarded: 25 };
  },
});
