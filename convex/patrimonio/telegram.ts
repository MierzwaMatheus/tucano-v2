import { v, ConvexError } from "convex/values";
import { internalAction, internalQuery, type ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { WishTrigger } from "./types";

export interface InlineButton {
  text: string;
  callback_data: string;
}

export interface InlineKeyboard {
  inline_keyboard: InlineButton[][];
}

export interface TelegramEntity {
  type: string;
  offset: number;
  length: number;
}

export interface TelegramCallbackQuery {
  id: string;
  from: { id: number };
  data?: string;
  message?: {
    message_id: number;
    chat: { id: number };
    text?: string;
    entities?: TelegramEntity[];
    reply_markup?: InlineKeyboard;
  };
}

export interface DueWish {
  id: string;
  name: string;
  amountCents: number;
  trigger: WishTrigger;
  createdAt: number;
}

export interface WishDecisionResult {
  wishName: string;
  movementId?: string;
  suggestedCents?: number;
  minCents?: number;
  potName?: string;
}

export type CallbackAction =
  | { kind: "wish"; decision: "buy" | "give_up"; wishId: string }
  | { kind: "transfer"; action: "all" | "other"; movementId: string; amountCents: number };

const DAY_MS = 24 * 60 * 60 * 1000;
const BUTTON_NAME_MAX = 18;
const GENERIC_ERROR = "Não deu para registrar agora. Tente de novo pelo app ou pelo Claude.";
const TRANSFER_XP = 25;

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

function shortName(name: string): string {
  return name.length > BUTTON_NAME_MAX ? `${name.slice(0, BUTTON_NAME_MAX).trimEnd()}…` : name;
}

export function wishCallbackData(decision: "buy" | "give_up", wishId: string): string {
  return `w:${decision === "buy" ? "b" : "g"}:${wishId}`;
}

export function transferCallbackData(action: "all" | "other", movementId: string, amountCents: number): string {
  return `t:${action === "all" ? "a" : "o"}:${movementId}:${amountCents}`;
}

export function parseCallbackData(data: string | undefined): CallbackAction | null {
  if (!data) return null;
  const parts = data.split(":");
  if (parts[0] === "w" && parts.length === 3 && parts[2]) {
    if (parts[1] === "b") return { kind: "wish", decision: "buy", wishId: parts[2] };
    if (parts[1] === "g") return { kind: "wish", decision: "give_up", wishId: parts[2] };
    return null;
  }
  if (parts[0] === "t" && parts.length === 4 && parts[2] && /^\d+$/.test(parts[3])) {
    const amountCents = Number(parts[3]);
    if (parts[1] === "a") return { kind: "transfer", action: "all", movementId: parts[2], amountCents };
    if (parts[1] === "o") return { kind: "transfer", action: "other", movementId: parts[2], amountCents };
  }
  return null;
}

export function buildDueWishesMessage(
  wishes: DueWish[],
  nowMs: number,
): { text: string; replyMarkup: InlineKeyboard } {
  const title =
    wishes.length === 1 ? "1 vontade venceu hoje" : `${wishes.length} vontades venceram hoje`;
  const items = wishes.map(
    (w) =>
      `• <b>${escapeHtml(w.name)}</b> · ${formatCentsShort(w.amountCents)}\n` +
      `${waitedText(w.createdAt, nowMs)} · gatilho: ${TRIGGER_LABELS[w.trigger]}`,
  );
  const text = [`<b>${title}</b>`, ...items, "Ainda quer? Responda aqui ou pelo Claude."].join("\n\n");
  const single = wishes.length === 1;
  const inline_keyboard = wishes.map((w) => [
    {
      text: single ? "Ainda quero" : `${shortName(w.name)}: ainda quero`,
      callback_data: wishCallbackData("buy", w.id),
    },
    { text: "Desisti", callback_data: wishCallbackData("give_up", w.id) },
  ]);
  return { text, replyMarkup: { inline_keyboard } };
}

export function buildBoughtText(wishName: string): string {
  return `${escapeHtml(wishName)} liberado. Compra registrada no Tucano.`;
}

export function buildGivenUpText(wishName: string): string {
  return `${escapeHtml(wishName)}: desistência registrada.`;
}

export function buildGiveUpMessage(input: {
  movementId: string;
  suggestedCents: number;
  minCents: number;
  potName: string;
}): { text: string; replyMarkup: InlineKeyboard } {
  const amount = formatCents(input.suggestedCents);
  return {
    text: `Boa. Manda ${amount} para <b>${escapeHtml(input.potName)}</b> e toque em Transferi quando fizer.`,
    replyMarkup: {
      inline_keyboard: [
        [{ text: `Transferi ${amount}`, callback_data: transferCallbackData("all", input.movementId, input.suggestedCents) }],
        [{ text: "Transferi outro valor", callback_data: transferCallbackData("other", input.movementId, input.minCents) }],
      ],
    },
  };
}

export function buildTransferDoneText(xp: number): string {
  return xp > 0 ? `Guardado. +${xp} XP.` : "Guardado.";
}

export function buildOtherAmountText(minCents: number): string {
  return `Ajuste o valor pelo app ou pelo Claude. O mínimo é ${formatCents(minCents)}.`;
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

const ENTITY_TAGS: Record<string, string> = { bold: "b", italic: "i", underline: "u", strikethrough: "s", code: "code" };

export function entitiesToHtml(text: string, entities: TelegramEntity[] = []): string {
  const opens = new Map<number, string[]>();
  const closes = new Map<number, string[]>();
  for (const e of entities) {
    const tag = ENTITY_TAGS[e.type];
    if (!tag) continue;
    opens.set(e.offset, [...(opens.get(e.offset) ?? []), `<${tag}>`]);
    closes.set(e.offset + e.length, [`</${tag}>`, ...(closes.get(e.offset + e.length) ?? [])]);
  }
  let out = "";
  for (let i = 0; i <= text.length; i++) {
    out += (closes.get(i) ?? []).join("") + (opens.get(i) ?? []).join("");
    if (i < text.length) out += escapeHtml(text[i]);
  }
  return out;
}

export function withoutRowsFor(markup: InlineKeyboard | undefined, id: string): InlineKeyboard {
  const rows = markup?.inline_keyboard ?? [];
  return {
    inline_keyboard: rows.filter((row) => !row.some((b) => b.callback_data.split(":")[2] === id)),
  };
}

async function callTelegram(method: string, payload: Record<string, unknown>): Promise<void> {
  await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function sendTelegramMessage(
  chatId: number,
  text: string,
  replyMarkup?: InlineKeyboard,
): Promise<void> {
  await callTelegram("sendMessage", {
    chat_id: chatId,
    text,
    parse_mode: "HTML",
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

export async function answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
  await callTelegram("answerCallbackQuery", {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

export async function editMessageText(
  chatId: number,
  messageId: number,
  text: string,
  replyMarkup?: InlineKeyboard,
): Promise<void> {
  await callTelegram("editMessageText", {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: "HTML",
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

function friendlyError(error: unknown): string {
  if (error instanceof ConvexError && typeof error.data === "string") return error.data;
  return GENERIC_ERROR;
}

async function appendToMessage(
  query: TelegramCallbackQuery,
  chatId: number,
  line: string,
  itemId: string,
): Promise<void> {
  const message = query.message;
  if (!message) {
    await sendTelegramMessage(chatId, line);
    return;
  }
  const original = entitiesToHtml(message.text ?? "", message.entities);
  const text = original ? `${original}\n\n${line}` : line;
  await editMessageText(chatId, message.message_id, text, withoutRowsFor(message.reply_markup, itemId));
}

async function runCallbackAction(
  ctx: ActionCtx,
  userId: Id<"users">,
  query: TelegramCallbackQuery,
  action: CallbackAction,
): Promise<void> {
  const chatId = query.message?.chat.id ?? query.from.id;
  if (action.kind === "wish") {
    const result: WishDecisionResult = await ctx.runMutation(internal.patrimonio.wishes.decideWishForUser, {
      userId,
      wishId: action.wishId as Id<"wishes">,
      decision: action.decision,
    });
    if (action.decision === "buy") {
      await appendToMessage(query, chatId, buildBoughtText(result.wishName), action.wishId);
      return;
    }
    await appendToMessage(query, chatId, buildGivenUpText(result.wishName), action.wishId);
    if (result.movementId && result.suggestedCents && result.potName) {
      const { text, replyMarkup } = buildGiveUpMessage({
        movementId: result.movementId,
        suggestedCents: result.suggestedCents,
        minCents: result.minCents ?? result.suggestedCents,
        potName: result.potName,
      });
      await sendTelegramMessage(chatId, text, replyMarkup);
    }
    return;
  }
  if (action.action === "other") {
    await sendTelegramMessage(chatId, buildOtherAmountText(action.amountCents));
    return;
  }
  const result: unknown = await ctx.runMutation(internal.patrimonio.wishes.confirmTransferForUser, {
    userId,
    movementId: action.movementId as Id<"potMovements">,
    amountCents: action.amountCents,
  });
  const text = buildTransferDoneText(xpFromResult(result));
  if (query.message) await editMessageText(chatId, query.message.message_id, text);
  else await sendTelegramMessage(chatId, text);
}

function xpFromResult(result: unknown): number {
  if (result && typeof result === "object") {
    const r = result as Record<string, unknown>;
    for (const key of ["xpAwarded", "awarded", "xp"]) {
      if (typeof r[key] === "number") return r[key] as number;
    }
  }
  return TRANSFER_XP;
}

export async function handleCallbackQuery(
  ctx: ActionCtx,
  query: TelegramCallbackQuery,
  authorizedTelegramId: string | undefined,
): Promise<Response> {
  const telegramId = String(query.from.id);
  if (telegramId !== authorizedTelegramId) {
    console.log("[Telegram Webhook] Telegram ID não autorizado:", telegramId);
    await answerCallbackQuery(query.id, "Acesso não autorizado.");
    return new Response("Proibido", { status: 403 });
  }
  const user = await ctx.runQuery(internal.telegramHelpers.findUserByTelegramIdInternal, { telegramId });
  if (!user) {
    await answerCallbackQuery(query.id, "Usuário não vinculado. Faça login no app primeiro.");
    return new Response("OK");
  }
  const action = parseCallbackData(query.data);
  if (!action) {
    await answerCallbackQuery(query.id, "Esse botão não vale mais.");
    return new Response("OK");
  }
  try {
    await runCallbackAction(ctx, user._id, query, action);
  } catch (error) {
    console.error("[Telegram Webhook] Erro no botão:", error);
    await sendTelegramMessage(query.message?.chat.id ?? query.from.id, friendlyError(error));
  }
  await answerCallbackQuery(query.id);
  return new Response("OK");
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
      const { text, replyMarkup } = buildDueWishesMessage(group.wishes, nowMs);
      await sendTelegramMessage(Number(telegramId), text, replyMarkup);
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
