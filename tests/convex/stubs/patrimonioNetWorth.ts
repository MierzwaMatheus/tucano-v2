// @ts-nocheck
import { v } from "convex/values";
import { internalMutation } from "../../../convex/_generated/server";

export const takeMonthlySnapshot = internalMutation({
  args: { nowMs: v.number() },
  handler: async (ctx, { nowMs }) => {
    const users = await ctx.db.query("users").take(10);
    for (const u of users) {
      await ctx.db.insert("netWorthSnapshots", {
        userId: u._id, year: 2026, month: 12, potsCents: 0, investmentsCents: 0, checkingCents: 0,
        openInvoicesCents: 0, futureInstallmentsCents: 0, loansCents: 0, assetsCents: 0,
        debtsCents: 0, netCents: 0, createdAt: nowMs,
      });
    }
    return null;
  },
});
