// @ts-nocheck
import { v } from "convex/values";
import { internalMutation } from "../../../convex/_generated/server";

export const releaseDueWithdrawals = internalMutation({
  args: { nowMs: v.number() },
  handler: async (ctx, { nowMs }) => {
    const rows = await ctx.db
      .query("potMovements")
      .withIndex("by_status_release", (q) => q.eq("status", "waiting").lte("releaseAt", nowMs))
      .collect();
    const out = [];
    for (const m of rows) {
      await ctx.db.patch(m._id, { status: "confirmed", confirmedAt: nowMs });
      const pot = await ctx.db.get(m.potId);
      out.push({ userId: m.userId, potName: pot.name, amountCents: m.amountCents });
    }
    return out;
  },
});
