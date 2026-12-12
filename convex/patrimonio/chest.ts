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
import { awardXp } from "./core";
import { formatCents, monthStartMs } from "./gameClock";
import { rewardView } from "./gameViews";
import { hasChestWaiting, reviewForWeek } from "./review";
import { activeSeasonFor } from "./seasons";
import { getSettingsFor } from "./settings";
import { weekStartFor } from "../lib/patrimonio";
import type { ChestResult, RewardsView } from "./types";

export const SCROLL_CHANCE = 0.15;

export const DECORATIONS = [
  "Estandarte verde na torre",
  "Lanterna no portão",
  "Mapa emoldurado no salão",
  "Bandeira de vigia",
  "Tapeçaria da muralha",
  "Vaso de samambaia no pátio",
  "Sino da torre",
  "Banco de pedra no jardim",
];

export type Rng = () => number;

type Prize =
  | { kind: "item"; name: string; description?: string; seasonId: Id<"seasons"> }
  | { kind: "chapter"; name: string; index: number; seasonId: Id<"seasons"> }
  | { kind: "decoration"; name: string; description?: string };

export async function scrollsSpentThisMonth(
  db: DatabaseReader,
  userId: Id<"users">,
  nowMs: number,
): Promise<number> {
  const since = monthStartMs(nowMs);
  const scrolls = await db
    .query("rewards")
    .withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", "scroll"))
    .collect();
  return scrolls
    .filter((s) => s.createdAt >= since)
    .reduce((sum, s) => sum + (s.maxCents ?? 0), 0);
}

function pick<T>(list: T[], rng: Rng): T {
  const index = Math.min(list.length - 1, Math.max(0, Math.floor(rng() * list.length)));
  return list[index];
}

async function gamePrizes(
  db: DatabaseReader,
  userId: Id<"users">,
  season: Doc<"seasons"> | null,
): Promise<Prize[]> {
  const owned = await db
    .query("rewards")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const ownedDecorations = new Set(
    owned.filter((r) => r.kind === "decoration").map((r) => r.name),
  );
  const freshDecorations = DECORATIONS.filter((d) => !ownedDecorations.has(d));
  const decorations: Prize[] = (freshDecorations.length > 0 ? freshDecorations : DECORATIONS).map(
    (name) => ({ kind: "decoration", name, description: "Decoração para a fortaleza." }),
  );
  if (!season) return decorations;

  const ownedItems = new Set(
    owned.filter((r) => r.kind === "item" && r.seasonId === season._id).map((r) => r.name),
  );
  const items: Prize[] = season.items
    .filter((i) => !ownedItems.has(i.name))
    .map((i) => ({ kind: "item", name: i.name, description: i.description, seasonId: season._id }));
  const nextChapter = season.chapters.findIndex((c) => c.unlockedAt === undefined);
  const chapters: Prize[] =
    nextChapter >= 0
      ? [{ kind: "chapter", name: season.chapters[nextChapter].title, index: nextChapter, seasonId: season._id }]
      : [];
  return [...items, ...chapters, ...decorations];
}

export async function openChestFor(
  ctx: MutationCtx,
  userId: Id<"users">,
  reviewId: Id<"weeklyReviews">,
  nowMs: number,
  rng: Rng,
): Promise<ChestResult> {
  const review = await ctx.db.get(reviewId);
  if (!review || review.userId !== userId) throw new Error("Revisão não encontrada.");
  if (review.chestOpenedAt !== undefined) throw new Error("Esse baú já foi aberto.");
  if (review.bestiarySeenAt === undefined) {
    throw new Error("O baú abre no último passo: antes, veja o bestiário da semana.");
  }

  const settings = await getSettingsFor(ctx.db, userId);
  const spent = await scrollsSpentThisMonth(ctx.db, userId, nowMs);
  const scrollEligible =
    settings.scrollMaxCents > 0 && settings.funBudgetCents - spent >= settings.scrollMaxCents;

  let rewardId: Id<"rewards">;
  if (scrollEligible && rng() < SCROLL_CHANCE) {
    rewardId = await ctx.db.insert("rewards", {
      userId,
      kind: "scroll",
      name: "Pergaminho de compra livre",
      description: `Uma compra de até ${formatCents(settings.scrollMaxCents)} sem sala de espera. Sai da verba de diversão do mês.`,
      reviewId,
      maxCents: settings.scrollMaxCents,
      createdAt: nowMs,
    });
  } else {
    const season = await activeSeasonFor(ctx.db, userId);
    const prize = pick(await gamePrizes(ctx.db, userId, season), rng);
    if (prize.kind === "chapter" && season) {
      await ctx.db.patch(season._id, {
        chapters: season.chapters.map((c, i) => (i === prize.index ? { ...c, unlockedAt: nowMs } : c)),
      });
    }
    rewardId = await ctx.db.insert("rewards", {
      userId,
      kind: prize.kind,
      name: prize.name,
      ...(prize.kind !== "chapter" && prize.description ? { description: prize.description } : {}),
      ...(prize.kind !== "decoration" ? { seasonId: prize.seasonId } : {}),
      reviewId,
      createdAt: nowMs,
    });
  }

  await ctx.db.patch(reviewId, {
    chestOpenedAt: nowMs,
    rewardId,
    status: "done",
    completedAt: nowMs,
  });
  const chestXp = await awardXp(ctx, userId, "chest_opened", `chest:${reviewId}`);
  const reviewXp = await awardXp(ctx, userId, "review_done", `review:${review.weekStart}`);
  return {
    reward: rewardView((await ctx.db.get(rewardId))!),
    reviewDone: true,
    xpAwarded: chestXp.awarded + reviewXp.awarded,
  };
}

export async function rewardsViewFor(
  db: DatabaseReader,
  userId: Id<"users">,
  nowMs: number,
): Promise<RewardsView> {
  const rewards = await db
    .query("rewards")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .collect();
  const settings = await getSettingsFor(db, userId);
  const spent = await scrollsSpentThisMonth(db, userId, nowMs);
  return {
    inventory: rewards.filter((r) => r.kind !== "scroll").map(rewardView),
    scrolls: rewards.filter((r) => r.kind === "scroll" && r.usedAt === undefined).map(rewardView),
    funBudgetLeftCents: Math.max(0, settings.funBudgetCents - spent),
  };
}

export const openChest = mutation({
  args: { reviewId: v.id("weeklyReviews") },
  handler: async (ctx, { reviewId }): Promise<ChestResult> => {
    const userId = await requireUserId(ctx);
    return await openChestFor(ctx, userId, reviewId, Date.now(), Math.random);
  },
});

export const listRewards = query({
  args: {},
  handler: async (ctx): Promise<RewardsView> => {
    const userId = await requireUserId(ctx);
    return await rewardsViewFor(ctx.db, userId, Date.now());
  },
});

export async function chestReviewFor(
  db: DatabaseReader,
  userId: Id<"users">,
  nowMs: number,
): Promise<Id<"weeklyReviews">> {
  const current = await reviewForWeek(db, userId, weekStartFor(nowMs));
  if (current && hasChestWaiting(current)) return current._id;
  const all = await db
    .query("weeklyReviews")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const waiting = all
    .filter((r) => r.status === "open" && hasChestWaiting(r))
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  if (waiting.length === 0) {
    throw new Error(
      "Não há baú para abrir: conclua as transferências, os saldos e o bestiário da revisão antes.",
    );
  }
  return waiting[0]._id;
}

export const openChestInternal = internalMutation({
  args: { userId: v.id("users"), reviewId: v.optional(v.id("weeklyReviews")) },
  handler: async (ctx, { userId, reviewId }): Promise<ChestResult> =>
    await asToolError(async () => {
      const nowMs = Date.now();
      const id = reviewId ?? (await chestReviewFor(ctx.db, userId, nowMs));
      return await openChestFor(ctx, userId, id, nowMs, Math.random);
    }),
});

export const listRewardsInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<RewardsView> =>
    await rewardsViewFor(ctx.db, userId, Date.now()),
});
