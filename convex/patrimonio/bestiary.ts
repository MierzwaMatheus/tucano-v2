import { v } from "convex/values";
import { internalQuery, query, type DatabaseReader } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireUserId } from "../lib/ownership";
import { weekStartFor } from "../lib/patrimonio";
import { localParts } from "./gameClock";
import { TRIGGERS } from "./gameViews";
import { activeSeasonFor } from "./seasons";
import type { BestiaryEntry, BestiaryView, WishTrigger } from "./types";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function creatureName(trigger: WishTrigger, hour: number | null): string {
  switch (trigger) {
    case "tedio":
      if (hour === null) return "O Tédio sem hora";
      return hour === 1 ? "O Tédio da 1h" : `O Tédio das ${hour}h`;
    case "estresse":
      return "A Sombra do Estresse";
    case "anuncio":
      return "O Arauto das Ofertas";
    default:
      return "Criatura sem nome";
  }
}

function commonHour(wishes: Doc<"wishes">[]): number | null {
  if (wishes.length === 0) return null;
  const counts = new Map<number, { n: number; last: number }>();
  for (const w of wishes) {
    const hour = localParts(w.createdAt).hour;
    const cur = counts.get(hour) ?? { n: 0, last: 0 };
    counts.set(hour, { n: cur.n + 1, last: Math.max(cur.last, w.createdAt) });
  }
  let best: [number, { n: number; last: number }] | null = null;
  for (const entry of counts) {
    if (!best || entry[1].n > best[1].n || (entry[1].n === best[1].n && entry[1].last > best[1].last)) {
      best = entry;
    }
  }
  return best ? best[0] : null;
}

function entryFor(trigger: WishTrigger, all: Doc<"wishes">[]): BestiaryEntry {
  const wishes = all.filter((w) => w.trigger === trigger);
  const givenUp = wishes.filter((w) => w.status === "given_up");
  const scroll = wishes.filter((w) => w.status === "scroll");
  const hour = commonHour(wishes);
  return {
    trigger,
    creature: creatureName(trigger, hour),
    commonHour: hour,
    total: wishes.length,
    heldCount: givenUp.length + scroll.length,
    givenUpCount: givenUp.length,
    boughtCount: wishes.filter((w) => w.status === "bought").length,
    savedCents: givenUp.reduce((sum, w) => sum + (w.transferredCents ?? 0), 0),
    lastSeenAt: wishes.reduce<number | null>((max, w) => (max === null || w.createdAt > max ? w.createdAt : max), null),
  };
}

export async function bestiaryViewFor(
  db: DatabaseReader,
  userId: Id<"users">,
  nowMs: number,
): Promise<BestiaryView> {
  const wishes = await db
    .query("wishes")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const season = await activeSeasonFor(db, userId);
  const seasonWishes = season
    ? wishes.filter((w) => w.createdAt >= season.startsAt && w.createdAt <= season.endsAt)
    : wishes;
  const weekWishes = wishes.filter((w) => w.createdAt > nowMs - WEEK_MS && w.createdAt <= nowMs);
  const weekEntries = TRIGGERS.map((t) => entryFor(t, weekWishes));
  let villain: BestiaryEntry | null = null;
  for (const entry of weekEntries) {
    if (entry.total === 0) continue;
    if (
      !villain ||
      entry.total > villain.total ||
      (entry.total === villain.total && entry.boughtCount > villain.boughtCount)
    ) {
      villain = entry;
    }
  }
  return {
    weekStart: weekStartFor(nowMs),
    scope: season ? "season" : "all",
    entries: TRIGGERS.map((t) => entryFor(t, seasonWishes)),
    weekEntries,
    villain: villain
      ? { trigger: villain.trigger, creature: villain.creature, total: villain.total }
      : null,
  };
}

export const getBestiary = query({
  args: {},
  handler: async (ctx): Promise<BestiaryView> => {
    const userId = await requireUserId(ctx);
    return await bestiaryViewFor(ctx.db, userId, Date.now());
  },
});

export const getBestiaryInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<BestiaryView> =>
    await bestiaryViewFor(ctx.db, userId, Date.now()),
});
