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
import { asToolError } from "../lib/mcpHelpers";
import { requireUserId } from "../lib/ownership";
import { weekStartFor } from "../lib/patrimonio";
import { localParts } from "./gameClock";
import { rewardView } from "./gameViews";
import type { PotMovementView, ReviewStep, WeeklyReviewView } from "./types";

const REVIEW_HOUR = 18;

export const reviewStep = v.union(
  v.literal("transfers"),
  v.literal("balances"),
  v.literal("bestiary"),
);

export function isReviewDay(nowMs: number): boolean {
  const p = localParts(nowMs);
  return p.weekday === 0 && p.hour >= REVIEW_HOUR;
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

export async function pendingTransfersFor(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<Doc<"potMovements">[]> {
  return await db
    .query("potMovements")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "suggested"))
    .collect();
}

export async function reviewForWeek(
  db: DatabaseReader,
  userId: Id<"users">,
  weekStart: string,
): Promise<Doc<"weeklyReviews"> | null> {
  return await db
    .query("weeklyReviews")
    .withIndex("by_user_week", (q) => q.eq("userId", userId).eq("weekStart", weekStart))
    .unique();
}

export function hasChestWaiting(review: Doc<"weeklyReviews">): boolean {
  return review.bestiarySeenAt !== undefined && review.chestOpenedAt === undefined;
}

export async function weeklyReviewViewFor(
  db: DatabaseReader,
  userId: Id<"users">,
  nowMs: number,
): Promise<WeeklyReviewView> {
  const weekStart = weekStartFor(nowMs);
  const review = await reviewForWeek(db, userId, weekStart);
  const pending = await pendingTransfersFor(db, userId);
  const reward = review?.rewardId ? await db.get(review.rewardId) : null;
  const all = await db
    .query("weeklyReviews")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const pendingChests = all
    .filter((r) => r.weekStart !== weekStart && r.status === "open" && hasChestWaiting(r))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    .map((r) => ({ reviewId: r._id, weekStart: r.weekStart }));
  return {
    id: review?._id ?? null,
    weekStart,
    status: review?.status ?? "not_started",
    isReviewDay: isReviewDay(nowMs),
    steps: {
      transfersConfirmed: review?.transfersConfirmedAt !== undefined || pending.length === 0,
      balancesUpdated: review?.balancesUpdatedAt !== undefined,
      bestiarySeen: review?.bestiarySeenAt !== undefined,
      chestOpened: review?.chestOpenedAt !== undefined,
    },
    pendingTransfers: pending.map(movementView),
    reward: reward ? rewardView(reward) : null,
    pendingChests,
  };
}

export async function completeReviewStepFor(
  ctx: MutationCtx,
  userId: Id<"users">,
  step: ReviewStep,
  nowMs: number,
): Promise<WeeklyReviewView> {
  const weekStart = weekStartFor(nowMs);
  let review = await reviewForWeek(ctx.db, userId, weekStart);
  if (!review) {
    const id = await ctx.db.insert("weeklyReviews", {
      userId,
      weekStart,
      status: "open",
      createdAt: nowMs,
    });
    review = (await ctx.db.get(id))!;
  }
  if (step === "transfers") {
    if (review.transfersConfirmedAt === undefined) {
      await ctx.db.patch(review._id, { transfersConfirmedAt: nowMs });
    }
  } else if (step === "balances") {
    if (review.transfersConfirmedAt === undefined) {
      const pending = await pendingTransfersFor(ctx.db, userId);
      if (pending.length > 0) {
        throw new Error("Primeiro revise as transferências pendentes.");
      }
      await ctx.db.patch(review._id, { transfersConfirmedAt: nowMs });
    }
    if (review.balancesUpdatedAt === undefined) {
      await ctx.db.patch(review._id, { balancesUpdatedAt: nowMs });
    }
  } else {
    if (review.balancesUpdatedAt === undefined) {
      throw new Error("Primeiro atualize os saldos.");
    }
    if (review.bestiarySeenAt === undefined) {
      await ctx.db.patch(review._id, { bestiarySeenAt: nowMs });
    }
  }
  return await weeklyReviewViewFor(ctx.db, userId, nowMs);
}

export const getWeeklyReview = query({
  args: {},
  handler: async (ctx): Promise<WeeklyReviewView> => {
    const userId = await requireUserId(ctx);
    return await weeklyReviewViewFor(ctx.db, userId, Date.now());
  },
});

export const completeReviewStep = mutation({
  args: { step: reviewStep },
  handler: async (ctx, { step }): Promise<WeeklyReviewView> => {
    const userId = await requireUserId(ctx);
    return await completeReviewStepFor(ctx, userId, step, Date.now());
  },
});

export const getWeeklyReviewInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<WeeklyReviewView> =>
    await weeklyReviewViewFor(ctx.db, userId, Date.now()),
});

export const completeReviewStepInternal = internalMutation({
  args: { userId: v.id("users"), step: reviewStep },
  handler: async (ctx, { userId, step }): Promise<WeeklyReviewView> =>
    await asToolError(() => completeReviewStepFor(ctx, userId, step, Date.now())),
});
