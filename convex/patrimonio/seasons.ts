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
import { levelFor } from "../lib/patrimonio";
import { addMonthsMs, formatCents } from "./gameClock";
import { rewardView, TRIGGER_LABEL, TRIGGERS } from "./gameViews";
import type { SeasonView, WishTrigger } from "./types";

const SEASON_MONTHS = 3;

const chapterInput = v.object({ title: v.string(), text: v.string() });
const itemInput = v.object({ name: v.string(), description: v.optional(v.string()) });

export const manageSeasonArgs = {
  action: v.union(v.literal("create"), v.literal("update"), v.literal("finish")),
  seasonId: v.optional(v.id("seasons")),
  number: v.optional(v.number()),
  title: v.optional(v.string()),
  boss: v.optional(v.string()),
  startsAt: v.optional(v.number()),
  chapters: v.optional(v.array(chapterInput)),
  items: v.optional(v.array(itemInput)),
};

export interface ManageSeasonInput {
  action: "create" | "update" | "finish";
  seasonId?: Id<"seasons">;
  number?: number;
  title?: string;
  boss?: string;
  startsAt?: number;
  chapters?: { title: string; text: string }[];
  items?: { name: string; description?: string }[];
}

export async function activeSeasonFor(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<Doc<"seasons"> | null> {
  return await db
    .query("seasons")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "active"))
    .first();
}

export async function seasonViewFor(
  db: DatabaseReader,
  season: Doc<"seasons">,
): Promise<SeasonView> {
  const rewards = await db
    .query("rewards")
    .withIndex("by_user", (q) => q.eq("userId", season.userId))
    .collect();
  return {
    id: season._id,
    number: season.number,
    title: season.title,
    boss: season.boss,
    status: season.status,
    startsAt: season.startsAt,
    endsAt: season.endsAt,
    chapters: season.chapters.map((c) => ({
      title: c.title,
      text: c.text,
      unlockedAt: c.unlockedAt ?? null,
    })),
    items: season.items.map((i) => ({ name: i.name, description: i.description ?? null })),
    chronicle: season.chronicle,
    rewards: rewards
      .filter((r) => r.seasonId === season._id)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map(rewardView),
  };
}

function required(value: string | undefined, message: string): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) throw new Error(message);
  return trimmed;
}

function cleanChapters(chapters: { title: string; text: string }[]) {
  return chapters.map((c) => ({
    title: required(c.title, "Todo capítulo precisa de um título."),
    text: c.text.trim(),
  }));
}

function cleanItems(items: { name: string; description?: string }[]) {
  return items.map((i) => {
    const description = i.description?.trim();
    return {
      name: required(i.name, "Todo item precisa de um nome."),
      ...(description ? { description } : {}),
    };
  });
}

async function seasonToChange(
  db: DatabaseReader,
  userId: Id<"users">,
  seasonId: Id<"seasons"> | undefined,
): Promise<Doc<"seasons">> {
  if (seasonId) {
    const season = await db.get(seasonId);
    if (!season || season.userId !== userId) throw new Error("Temporada não encontrada.");
    if (season.status !== "active") throw new Error("Essa temporada já terminou.");
    return season;
  }
  const active = await activeSeasonFor(db, userId);
  if (!active) throw new Error("Não há temporada ativa.");
  return active;
}

export async function seasonSummaryText(
  db: DatabaseReader,
  season: Doc<"seasons">,
  endMs: number,
): Promise<string> {
  const userId = season.userId;
  const inPeriod = (at: number | undefined) =>
    at !== undefined && at >= season.startsAt && at <= endMs;

  const confirmed = await db
    .query("potMovements")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "confirmed"))
    .collect();
  const savedCents = confirmed
    .filter((m) => m.type === "deposit" && inPeriod(m.confirmedAt))
    .reduce((sum, m) => sum + m.amountCents, 0);

  const wishes = await db
    .query("wishes")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
  const won = wishes.filter(
    (w) => (w.status === "given_up" || w.status === "scroll") && inPeriod(w.resolvedAt),
  ).length;
  const counts = new Map<WishTrigger, number>();
  for (const w of wishes) {
    if (inPeriod(w.createdAt)) counts.set(w.trigger, (counts.get(w.trigger) ?? 0) + 1);
  }
  let topTrigger: WishTrigger | null = null;
  for (const trigger of TRIGGERS) {
    const n = counts.get(trigger) ?? 0;
    if (n > 0 && (topTrigger === null || n > (counts.get(topTrigger) ?? 0))) topTrigger = trigger;
  }

  const hero = await db
    .query("heroProgress")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();
  const level = levelFor(hero?.xp ?? 0).level;

  const parts = [
    `Temporada ${season.number}, ${season.title}, contra ${season.boss}.`,
    `Guardado nos potes: ${formatCents(savedCents)}.`,
    `${won} ${won === 1 ? "encontro vencido" : "encontros vencidos"}.`,
    topTrigger
      ? `Gatilho mais frequente: ${TRIGGER_LABEL[topTrigger]}.`
      : "Nenhuma vontade registrada.",
    `O herói terminou no nível ${level}.`,
  ];
  return parts.join(" ");
}

export async function finishSeasonFor(
  ctx: MutationCtx,
  season: Doc<"seasons">,
  nowMs: number,
): Promise<void> {
  const endMs = Math.min(nowMs, season.endsAt);
  const text = await seasonSummaryText(ctx.db, season, endMs);
  await ctx.db.patch(season._id, {
    status: "finished",
    chronicle: [...season.chronicle, { at: nowMs, text }],
  });
}

export async function manageSeasonFor(
  ctx: MutationCtx,
  userId: Id<"users">,
  input: ManageSeasonInput,
  nowMs: number,
): Promise<SeasonView> {
  if (input.action === "create") {
    if (await activeSeasonFor(ctx.db, userId)) {
      throw new Error("Já existe uma temporada ativa. Encerre a atual antes de abrir outra.");
    }
    const title = required(input.title, "A temporada precisa de um título.");
    const boss = required(input.boss, "A temporada precisa de um chefe.");
    const last = await ctx.db
      .query("seasons")
      .withIndex("by_user_number", (q) => q.eq("userId", userId))
      .order("desc")
      .first();
    const number = input.number ?? (last?.number ?? 0) + 1;
    if (!Number.isInteger(number) || number < 1) {
      throw new Error("O número da temporada precisa ser inteiro, a partir de 1.");
    }
    const taken = await ctx.db
      .query("seasons")
      .withIndex("by_user_number", (q) => q.eq("userId", userId).eq("number", number))
      .first();
    if (taken) throw new Error(`Já existe a temporada ${number}.`);
    const startsAt = input.startsAt ?? nowMs;
    const id = await ctx.db.insert("seasons", {
      userId,
      number,
      title,
      boss,
      status: "active",
      startsAt,
      endsAt: addMonthsMs(startsAt, SEASON_MONTHS),
      chapters: cleanChapters(input.chapters ?? []),
      items: cleanItems(input.items ?? []),
      chronicle: [],
      createdAt: nowMs,
    });
    return await seasonViewFor(ctx.db, (await ctx.db.get(id))!);
  }

  const season = await seasonToChange(ctx.db, userId, input.seasonId);
  if (input.action === "finish") {
    await finishSeasonFor(ctx, season, nowMs);
    return await seasonViewFor(ctx.db, (await ctx.db.get(season._id))!);
  }

  const patch: Partial<Doc<"seasons">> = {};
  if (input.title !== undefined) patch.title = required(input.title, "A temporada precisa de um título.");
  if (input.boss !== undefined) patch.boss = required(input.boss, "A temporada precisa de um chefe.");
  if (input.chapters !== undefined) {
    patch.chapters = cleanChapters(input.chapters).map((c, i) => {
      const unlockedAt = season.chapters[i]?.unlockedAt;
      return unlockedAt !== undefined ? { ...c, unlockedAt } : c;
    });
  }
  if (input.items !== undefined) patch.items = cleanItems(input.items);
  await ctx.db.patch(season._id, patch);
  return await seasonViewFor(ctx.db, (await ctx.db.get(season._id))!);
}

export async function activeSeasonViewFor(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<SeasonView | null> {
  const season = await activeSeasonFor(db, userId);
  return season ? await seasonViewFor(db, season) : null;
}

export async function chronicleFor(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<SeasonView[]> {
  const finished = await db
    .query("seasons")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "finished"))
    .collect();
  finished.sort((a, b) => b.number - a.number);
  return await Promise.all(finished.map((s) => seasonViewFor(db, s)));
}

export const manageSeason = mutation({
  args: manageSeasonArgs,
  handler: async (ctx, args): Promise<SeasonView> => {
    const userId = await requireUserId(ctx);
    return await manageSeasonFor(ctx, userId, args, Date.now());
  },
});

export const getActiveSeason = query({
  args: {},
  handler: async (ctx): Promise<SeasonView | null> => {
    const userId = await requireUserId(ctx);
    return await activeSeasonViewFor(ctx.db, userId);
  },
});

export const getChronicle = query({
  args: {},
  handler: async (ctx): Promise<SeasonView[]> => {
    const userId = await requireUserId(ctx);
    return await chronicleFor(ctx.db, userId);
  },
});

export const manageSeasonInternal = internalMutation({
  args: { userId: v.id("users"), ...manageSeasonArgs },
  handler: async (ctx, { userId, ...input }): Promise<SeasonView> =>
    await asToolError(() => manageSeasonFor(ctx, userId, input, Date.now())),
});

export const getActiveSeasonInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<SeasonView | null> =>
    await activeSeasonViewFor(ctx.db, userId),
});

export const getChronicleInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<SeasonView[]> => await chronicleFor(ctx.db, userId),
});

export const finishExpiredSeasons = internalMutation({
  args: { nowMs: v.optional(v.number()) },
  handler: async (ctx, args): Promise<{ finished: number }> => {
    const nowMs = args.nowMs ?? Date.now();
    let finished = 0;
    for await (const user of ctx.db.query("users")) {
      const active = await ctx.db
        .query("seasons")
        .withIndex("by_user_status", (q) => q.eq("userId", user._id).eq("status", "active"))
        .collect();
      for (const season of active) {
        if (season.endsAt <= nowMs) {
          await finishSeasonFor(ctx, season, nowMs);
          finished++;
        }
      }
    }
    return { finished };
  },
});
