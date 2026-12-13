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
