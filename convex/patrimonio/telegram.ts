import { v } from "convex/values";
import { internalAction, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import type { WishTrigger } from "./types";

export interface DueWish {
  id: string;
  name: string;
  amountCents: number;
  trigger: WishTrigger;
  createdAt: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const TRIGGER_LABELS: Record<WishTrigger, string> = {
  tedio: "tédio",
  estresse: "estresse",
  anuncio: "anúncio",
  outro: "outro",
};

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function groupThousands(reais: number): string {
  return String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatCents(cents: number): string {
  const abs = Math.abs(Math.round(cents));
  const sign = cents < 0 ? "-" : "";
  const reais = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  return `${sign}R$ ${groupThousands(reais)},${rest}`;
}

function formatCentsShort(cents: number): string {
  return Math.round(cents) % 100 === 0 ? formatCents(cents).slice(0, -3) : formatCents(cents);
}

function waitedText(createdAt: number, nowMs: number): string {
  const days = Math.floor((nowMs - createdAt) / DAY_MS);
  if (days <= 0) return "Guardado hoje";
  return days === 1 ? "Guardado há 1 dia" : `Guardado há ${days} dias`;
}

export function buildDueWishesMessage(wishes: DueWish[], nowMs: number): string {
  const title =
    wishes.length === 1 ? "1 vontade venceu hoje" : `${wishes.length} vontades venceram hoje`;
  const items = wishes.map(
    (w) =>
      `• <b>${escapeHtml(w.name)}</b> · ${formatCentsShort(w.amountCents)}\n` +
      `${waitedText(w.createdAt, nowMs)} · gatilho: ${TRIGGER_LABELS[w.trigger]}`,
  );
  return [`<b>${title}</b>`, ...items, "Ainda quer? Decida pelo Claude ou na aba Patrimônio."].join("\n\n");
}

export function buildWeeklyReviewMessage(input: { pendingTransfers: number; appUrl?: string }): string {
  const n = input.pendingTransfers;
  const transfers =
    n === 0
      ? "Nenhuma transferência esperando confirmação"
      : n === 1
        ? "1 transferência esperando confirmação"
        : `${n} transferências esperando confirmação`;
  const body = `<b>Revisão de domingo</b>\n\n${transfers} · baú esperando. Leva uns 5 minutos.`;
  if (!input.appUrl) return body;
  const url = `${input.appUrl.replace(/\/+$/, "")}/patrimonio`;
  return `${body}\n\n<a href="${escapeHtml(url)}">Abrir a revisão</a>`;
}

export function buildReleaseMessage(input: { potName: string; amountCents: number }): string {
  return `Liberado: ${formatCents(input.amountCents)} do pote <b>${escapeHtml(input.potName)}</b>.`;
}

async function callTelegram(method: string, payload: Record<string, unknown>): Promise<boolean> {
  const response = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return response.ok;
}

export async function sendTelegramMessage(chatId: number, text: string): Promise<boolean> {
  return await callTelegram("sendMessage", { chat_id: chatId, text, parse_mode: "HTML" });
}

export const getTelegramIdForUser = internalQuery({
  args: { userId: v.id("users") },
  returns: v.union(v.string(), v.null()),
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get(userId);
    return user?.telegramId ?? null;
  },
});

export const listWeeklyReviewTargets = internalQuery({
  args: {},
  returns: v.array(v.object({ telegramId: v.string(), pendingTransfers: v.number() })),
  handler: async (ctx) => {
    const users = await ctx.db
      .query("users")
      .withIndex("by_telegram_id", (q) => q.gt("telegramId", ""))
      .take(200);
    const targets: { telegramId: string; pendingTransfers: number }[] = [];
    for (const user of users) {
      if (!user.telegramId) continue;
      const pot = await ctx.db.query("savingsPots").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
      const wish = pot
        ? null
        : await ctx.db.query("wishes").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
      const investment =
        pot || wish
          ? null
          : await ctx.db.query("investments").withIndex("by_user", (q) => q.eq("userId", user._id)).first();
      if (!pot && !wish && !investment) continue;
      const pending = await ctx.db
        .query("potMovements")
        .withIndex("by_user_status", (q) => q.eq("userId", user._id).eq("status", "suggested"))
        .take(100);
      targets.push({ telegramId: user.telegramId, pendingTransfers: pending.length });
    }
    return targets;
  },
});

const cronArgs = { nowMs: v.optional(v.number()) };
const notifiedResult = v.object({ notified: v.number() });

export const sendDailyWishNotice = internalAction({
  args: cronArgs,
  returns: notifiedResult,
  handler: async (ctx, args) => {
    const nowMs = args.nowMs ?? Date.now();
    const groups = await ctx.runMutation(internal.patrimonio.wishes.markDueWishes, { nowMs });
    let notified = 0;
    for (const group of groups) {
      if (group.wishes.length === 0) continue;
      const telegramId = await ctx.runQuery(internal.patrimonio.telegram.getTelegramIdForUser, {
        userId: group.userId,
      });
      if (!telegramId) continue;
      await sendTelegramMessage(Number(telegramId), buildDueWishesMessage(group.wishes, nowMs));
      notified++;
    }
    return { notified };
  },
});

export const releaseWithdrawalsAndNotify = internalAction({
  args: cronArgs,
  returns: notifiedResult,
  handler: async (ctx, args) => {
    const nowMs = args.nowMs ?? Date.now();
    const released = await ctx.runMutation(internal.patrimonio.pots.releaseDueWithdrawals, { nowMs });
    let notified = 0;
    for (const item of released) {
      const telegramId = await ctx.runQuery(internal.patrimonio.telegram.getTelegramIdForUser, {
        userId: item.userId,
      });
      if (!telegramId) continue;
      await sendTelegramMessage(Number(telegramId), buildReleaseMessage(item));
      notified++;
    }
    return { notified };
  },
});

export const sendWeeklyReviewNotice = internalAction({
  args: cronArgs,
  returns: notifiedResult,
  handler: async (ctx): Promise<{ notified: number }> => {
    const targets: { telegramId: string; pendingTransfers: number }[] = await ctx.runQuery(internal.patrimonio.telegram.listWeeklyReviewTargets, {});
    const appUrl = process.env.APP_URL ?? process.env.SITE_URL;
    for (const target of targets) {
      await sendTelegramMessage(
        Number(target.telegramId),
        buildWeeklyReviewMessage({ pendingTransfers: target.pendingTransfers, appUrl }),
      );
    }
    return { notified: targets.length };
  },
});

export const monthlySnapshot = internalAction({
  args: cronArgs,
  returns: v.null(),
  handler: async (ctx, args) => {
    await ctx.runMutation(internal.patrimonio.netWorth.takeMonthlySnapshot, {
      nowMs: args.nowMs ?? Date.now(),
    });
    return null;
  },
});
