import { v } from "convex/values";
import { internalQuery, query, type DatabaseReader } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { requireUserId } from "../lib/ownership";
import { levelFor } from "../lib/patrimonio";
import { activeSeasonFor } from "./seasons";
import type { HeroView } from "./types";

const RECENT_EVENTS = 10;

export async function seasonEncountersWonFor(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<number> {
  const season = await activeSeasonFor(db, userId);
  if (!season) return 0;
  let won = 0;
  for (const status of ["given_up", "scroll"] as const) {
    const wishes = await db
      .query("wishes")
      .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", status))
      .collect();
    won += wishes.filter(
      (w) => w.resolvedAt !== undefined && w.resolvedAt >= season.startsAt && w.resolvedAt <= season.endsAt,
    ).length;
  }
  return won;
}

export async function heroViewFor(db: DatabaseReader, userId: Id<"users">): Promise<HeroView> {
  const hero = await db
    .query("heroProgress")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const info = levelFor(hero?.xp ?? 0);
  const events = await db
    .query("xpEvents")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(RECENT_EVENTS);
  return {
    xp: info.xp,
    level: info.level,
    levelStartXp: info.levelStartXp,
    nextLevelXp: info.nextLevelXp,
    xpIntoLevel: info.xpIntoLevel,
    xpForNextLevel: info.xpForNextLevel,
    recentEvents: events.map((e) => ({ action: e.action, xp: e.xp, createdAt: e.createdAt })),
    seasonEncountersWon: await seasonEncountersWonFor(db, userId),
  };
}

export const getHero = query({
  args: {},
  handler: async (ctx): Promise<HeroView> => {
    const userId = await requireUserId(ctx);
    return await heroViewFor(ctx.db, userId);
  },
});

export const getHeroInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<HeroView> => await heroViewFor(ctx.db, userId),
});
