// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import crons from "../../convex/crons";
import {
  buildDueWishesMessage,
  buildGiveUpMessage,
  buildReleaseMessage,
  buildTransferDoneText,
  buildWeeklyReviewMessage,
  entitiesToHtml,
  escapeHtml,
  formatCents,
  parseCallbackData,
  withoutRowsFor,
} from "../../convex/patrimonio/telegram";

const OWNER = "777";
process.env.TELEGRAM_SECRET = OWNER;
process.env.TELEGRAM_BOT_TOKEN = "bot-token";

const modules = {
  ...import.meta.glob("../../convex/**/*.ts"),
  "../../convex/patrimonio/wishes.ts": () => import("./stubs/patrimonioWishes"),
  "../../convex/patrimonio/pots.ts": () => import("./stubs/patrimonioPots"),
  "../../convex/patrimonio/netWorth.ts": () => import("./stubs/patrimonioNetWorth"),
};

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 12, 23, 0);
const ID = "k57abcdefghijklmnopqrstuvwxyz012";

let calls: { method: string; body: any }[] = [];

beforeEach(() => {
  calls = [];
  vi.stubGlobal("fetch", async (input, init) => {
    const url = String(input);
    const method = url.split("/").pop();
    calls.push({ method, body: init?.body ? JSON.parse(String(init.body)) : null });
    return Response.json({ ok: true, result: {} });
  });
});

afterEach(() => vi.unstubAllGlobals());

const sent = (method: string) => calls.filter((c) => c.method === method).map((c) => c.body);
const flatButtons = (markup) => markup.inline_keyboard.flat();

describe("mensagens", () => {
  test("formatCents e escapeHtml", () => {
    expect(formatCents(30000)).toBe("R$ 300,00");
    expect(formatCents(123456789)).toBe("R$ 1.234.567,89");
    expect(formatCents(5)).toBe("R$ 0,05");
    expect(escapeHtml("<a & b>")).toBe("&lt;a &amp; b&gt;");
  });

  test("vontades vencidas no formato aprovado", () => {
    const { text, replyMarkup } = buildDueWishesMessage(
      [
        { id: "w1", name: "Fone bluetooth", amountCents: 30000, trigger: "tedio", createdAt: NOW - 3 * DAY },
        { id: "w2", name: "Jaqueta <nova>", amountCents: 45050, trigger: "anuncio", createdAt: NOW - 1 * DAY },
      ],
      NOW,
    );
    expect(text).toBe(
      "<b>2 vontades venceram hoje</b>\n\n" +
        "• <b>Fone bluetooth</b> · R$ 300\nGuardado há 3 dias · gatilho: tédio\n\n" +
        "• <b>Jaqueta &lt;nova&gt;</b> · R$ 450,50\nGuardado há 1 dia · gatilho: anúncio\n\n" +
        "Ainda quer? Responda aqui ou pelo Claude.",
    );
    expect(replyMarkup.inline_keyboard).toEqual([
      [
        { text: "Fone bluetooth: ainda quero", callback_data: "w:b:w1" },
        { text: "Desisti", callback_data: "w:g:w1" },
      ],
      [
        { text: "Jaqueta <nova>: ainda quero", callback_data: "w:b:w2" },
        { text: "Desisti", callback_data: "w:g:w2" },
      ],
    ]);
  });

  test("uma vontade só usa singular e botões sem nome", () => {
    const { text, replyMarkup } = buildDueWishesMessage(
      [{ id: "w1", name: "Livro", amountCents: 8000, trigger: "outro", createdAt: NOW - 1000 }],
      NOW,
    );
    expect(text.startsWith("<b>1 vontade venceu hoje</b>")).toBe(true);
    expect(text).toContain("Guardado hoje · gatilho: outro");
    expect(replyMarkup.inline_keyboard[0].map((b) => b.text)).toEqual(["Ainda quero", "Desisti"]);
  });

  test("nome longo é encurtado no botão", () => {
    const { replyMarkup } = buildDueWishesMessage(
      [
        { id: "a", name: "Cadeira gamer ergonômica com apoio", amountCents: 1, trigger: "outro", createdAt: NOW },
        { id: "b", name: "X", amountCents: 1, trigger: "outro", createdAt: NOW },
      ],
      NOW,
    );
    expect(replyMarkup.inline_keyboard[0][0].text).toBe("Cadeira gamer ergo…: ainda quero");
  });

  test("desisti sugere a transferência com dois botões", () => {
    const { text, replyMarkup } = buildGiveUpMessage({
      movementId: ID, suggestedCents: 30000, minCents: 3000, potName: "Reserva de emergência",
    });
    expect(text).toBe("Boa. Manda R$ 300,00 para <b>Reserva de emergência</b> e toque em Transferi quando fizer.");
    expect(replyMarkup.inline_keyboard).toEqual([
      [{ text: "Transferi R$ 300,00", callback_data: `t:a:${ID}:30000` }],
      [{ text: "Transferi outro valor", callback_data: `t:o:${ID}:3000` }],
    ]);
  });

  test("callback_data cabe em 64 bytes", () => {
    const { replyMarkup } = buildGiveUpMessage({
      movementId: ID, suggestedCents: 999999999999, minCents: 99999999999, potName: "x",
    });
    for (const b of flatButtons(replyMarkup)) {
      expect(new TextEncoder().encode(b.callback_data).length).toBeLessThanOrEqual(64);
    }
  });

  test("parse do callback_data", () => {
    expect(parseCallbackData("w:b:abc")).toEqual({ kind: "wish", decision: "buy", wishId: "abc" });
    expect(parseCallbackData("w:g:abc")).toEqual({ kind: "wish", decision: "give_up", wishId: "abc" });
    expect(parseCallbackData("t:a:m1:30000")).toEqual({ kind: "transfer", action: "all", movementId: "m1", amountCents: 30000 });
    expect(parseCallbackData("t:o:m1:3000")).toEqual({ kind: "transfer", action: "other", movementId: "m1", amountCents: 3000 });
    expect(parseCallbackData("w:x:abc")).toBeNull();
    expect(parseCallbackData("t:a:m1:abc")).toBeNull();
    expect(parseCallbackData("w:b:")).toBeNull();
    expect(parseCallbackData(undefined)).toBeNull();
  });

  test("transferência confirmada mostra o XP", () => {
    expect(buildTransferDoneText(25)).toBe("Guardado. +25 XP.");
    expect(buildTransferDoneText(0)).toBe("Guardado.");
  });

  test("revisão de domingo com e sem link", () => {
    expect(buildWeeklyReviewMessage({ pendingTransfers: 2 })).toBe(
      "<b>Revisão de domingo</b>\n\n2 transferências esperando confirmação · baú esperando. Leva uns 5 minutos.",
    );
    expect(buildWeeklyReviewMessage({ pendingTransfers: 1, appUrl: "https://app.test/" })).toBe(
      "<b>Revisão de domingo</b>\n\n1 transferência esperando confirmação · baú esperando. Leva uns 5 minutos.\n\n" +
        '<a href="https://app.test/patrimonio">Abrir a revisão</a>',
    );
    expect(buildWeeklyReviewMessage({ pendingTransfers: 0 })).toContain("Nenhuma transferência esperando confirmação");
  });

  test("retirada liberada", () => {
    expect(buildReleaseMessage({ potName: "Viagem", amountCents: 50000 })).toBe("Liberado: R$ 500,00 do pote <b>Viagem</b>.");
  });

  test("entidades voltam a HTML e linhas do item saem do teclado", () => {
    expect(
      entitiesToHtml("Oi Fone <x>", [{ type: "bold", offset: 3, length: 4 }]),
    ).toBe("Oi <b>Fone</b> &lt;x&gt;");
    const markup = {
      inline_keyboard: [
        [{ text: "a", callback_data: "w:b:1" }, { text: "b", callback_data: "w:g:1" }],
        [{ text: "c", callback_data: "w:b:2" }, { text: "d", callback_data: "w:g:2" }],
      ],
    };
    expect(withoutRowsFor(markup, "1")).toEqual({ inline_keyboard: [markup.inline_keyboard[1]] });
  });
});

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "a@a.com", telegramId: OWNER }));
  const potId = await t.run((c) =>
    c.db.insert("savingsPots", {
      userId, name: "Reserva de emergência", kind: "emergency", status: "active",
      targetCents: 100000, balanceCents: 0, builtMaxCents: 0, createdAt: 1, updatedAt: 1,
    }),
  );
  const wishId = await t.run((c) =>
    c.db.insert("wishes", {
      userId, name: "Fone bluetooth", amountCents: 30000, trigger: "tedio", tier: "medium",
      status: "due", releaseAt: NOW, createdAt: NOW - 3 * DAY,
    }),
  );
  return { t, userId, potId, wishId };
}

function callback(t, data, { from = Number(OWNER), header = OWNER, message = undefined } = {}) {
  return t.fetch("/telegram/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Telegram-Bot-Api-Secret-Token": header },
    body: JSON.stringify({
      update_id: 1,
      callback_query: {
        id: "cb1",
        from: { id: from },
        data,
        message: message ?? { message_id: 10, chat: { id: Number(OWNER) }, text: "Oi" },
      },
    }),
  });
}

describe("webhook com callback_query", () => {
  test("token secreto errado é recusado", async () => {
    const { t, wishId } = await setup();
    const res = await callback(t, `w:b:${wishId}`, { header: "outro" });
    expect(res.status).toBe(401);
    expect((await t.run((c) => c.db.get(wishId))).status).toBe("due");
  });

  test("telegramId não autorizado é recusado e o botão para de carregar", async () => {
    const { t, wishId } = await setup();
    const res = await callback(t, `w:b:${wishId}`, { from: 999 });
    expect(res.status).toBe(403);
    expect(sent("answerCallbackQuery")).toEqual([{ callback_query_id: "cb1", text: "Acesso não autorizado." }]);
    expect((await t.run((c) => c.db.get(wishId))).status).toBe("due");
  });

  test("ainda quero registra a compra e edita a mensagem do item", async () => {
    const { t, wishId } = await setup();
    const message = {
      message_id: 10,
      chat: { id: Number(OWNER) },
      text: "2 vontades venceram hoje",
      entities: [{ type: "bold", offset: 0, length: 24 }],
      reply_markup: {
        inline_keyboard: [
          [{ text: "a", callback_data: `w:b:${wishId}` }, { text: "b", callback_data: `w:g:${wishId}` }],
          [{ text: "c", callback_data: "w:b:outro" }, { text: "d", callback_data: "w:g:outro" }],
        ],
      },
    };
    const res = await callback(t, `w:b:${wishId}`, { message });
    expect(res.status).toBe(200);
    expect((await t.run((c) => c.db.get(wishId))).status).toBe("bought");
    const [edit] = sent("editMessageText");
    expect(edit).toMatchObject({ chat_id: Number(OWNER), message_id: 10, parse_mode: "HTML" });
    expect(edit.text).toBe("<b>2 vontades venceram hoje</b>\n\nFone bluetooth liberado. Compra registrada no Tucano.");
    expect(edit.reply_markup).toEqual({ inline_keyboard: [message.reply_markup.inline_keyboard[1]] });
    expect(sent("answerCallbackQuery")).toEqual([{ callback_query_id: "cb1" }]);
  });

  test("desisti pede a transferência com botões", async () => {
    const { t, wishId } = await setup();
    await callback(t, `w:g:${wishId}`);
    expect((await t.run((c) => c.db.get(wishId))).status).toBe("given_up");
    const [movement] = await t.run((c) => c.db.query("potMovements").collect());
    const [msg] = sent("sendMessage");
    expect(msg.text).toBe("Boa. Manda R$ 300,00 para <b>Reserva de emergência</b> e toque em Transferi quando fizer.");
    expect(flatButtons(msg.reply_markup).map((b) => b.callback_data)).toEqual([
      `t:a:${movement._id}:30000`,
      `t:o:${movement._id}:3000`,
    ]);
    expect(sent("answerCallbackQuery")).toHaveLength(1);
  });

  test("transferi confirma com o valor sugerido", async () => {
    const { t, wishId } = await setup();
    await callback(t, `w:g:${wishId}`);
    const [movement] = await t.run((c) => c.db.query("potMovements").collect());
    calls = [];
    await callback(t, `t:a:${movement._id}:30000`, {
      message: { message_id: 11, chat: { id: Number(OWNER) }, text: "Boa." },
    });
    expect(await t.run((c) => c.db.get(movement._id))).toMatchObject({ status: "confirmed", amountCents: 30000 });
    const [edit] = sent("editMessageText");
    expect(edit).toMatchObject({ message_id: 11, text: "Guardado. +25 XP." });
    expect(sent("answerCallbackQuery")).toHaveLength(1);
  });

  test("outro valor pede ajuste pelo app ou pelo Claude", async () => {
    const { t } = await setup();
    await callback(t, `t:o:${ID}:3000`);
    const [msg] = sent("sendMessage");
    expect(msg.text).toBe("Ajuste o valor pelo app ou pelo Claude. O mínimo é R$ 30,00.");
    expect(sent("answerCallbackQuery")).toHaveLength(1);
  });

  test("erro vira texto amigável", async () => {
    const { t, wishId } = await setup();
    await t.run((c) => c.db.patch(wishId, { status: "bought" }));
    const res = await callback(t, `w:b:${wishId}`);
    expect(res.status).toBe(200);
    expect(sent("sendMessage")[0].text).toBe("Não deu para registrar agora. Tente de novo pelo app ou pelo Claude.");
    expect(sent("answerCallbackQuery")).toHaveLength(1);
  });

  test("botão desconhecido só para de carregar", async () => {
    const { t } = await setup();
    await callback(t, "zz");
    expect(sent("answerCallbackQuery")).toEqual([{ callback_query_id: "cb1", text: "Esse botão não vale mais." }]);
  });
});

describe("agendamentos", () => {
  test("crons registrados no horário de São Paulo", () => {
    const byName = Object.fromEntries(Object.values(crons.crons).map((c) => [c.name, c.schedule]));
    expect(byName["patrimonio/telegram:sendDailyWishNotice"]).toEqual({ type: "daily", hourUTC: 23, minuteUTC: 0 });
    expect(byName["patrimonio/telegram:releaseWithdrawalsAndNotify"]).toEqual({ type: "hourly", minuteUTC: 7 });
    expect(byName["patrimonio/telegram:sendWeeklyReviewNotice"]).toEqual({ type: "weekly", dayOfWeek: "sunday", hourUTC: 21, minuteUTC: 0 });
    expect(byName["patrimonio/telegram:monthlySnapshot"]).toEqual({ type: "monthly", day: 1, hourUTC: 3, minuteUTC: 5 });
  });

  test("aviso diário manda as vontades vencidas a quem tem Telegram", async () => {
    const { t, userId } = await setup();
    const other = await t.run((c) => c.db.insert("users", { email: "b@b.com" }));
    await t.run(async (c) => {
      await c.db.insert("wishes", {
        userId, name: "Tênis", amountCents: 20000, trigger: "estresse", tier: "medium",
        status: "waiting", releaseAt: NOW - 1, createdAt: NOW - 3 * DAY,
      });
      await c.db.insert("wishes", {
        userId: other, name: "Relógio", amountCents: 20000, trigger: "estresse", tier: "medium",
        status: "waiting", releaseAt: NOW - 1, createdAt: NOW - 3 * DAY,
      });
    });
    const r = await t.action(internal.patrimonio.telegram.sendDailyWishNotice, { nowMs: NOW });
    expect(r).toEqual({ notified: 1 });
    const [msg] = sent("sendMessage");
    expect(msg.chat_id).toBe(Number(OWNER));
    expect(msg.text).toContain("<b>1 vontade venceu hoje</b>");
    expect(msg.text).toContain("<b>Tênis</b>");
  });

  test("retiradas liberadas viram aviso", async () => {
    const { t, userId, potId } = await setup();
    await t.run((c) =>
      c.db.insert("potMovements", {
        userId, potId, type: "withdrawal", amountCents: 50000, status: "waiting",
        source: "manual", releaseAt: NOW - 1, createdAt: 1,
      }),
    );
    const r = await t.action(internal.patrimonio.telegram.releaseWithdrawalsAndNotify, { nowMs: NOW });
    expect(r).toEqual({ notified: 1 });
    expect(sent("sendMessage")[0].text).toBe("Liberado: R$ 500,00 do pote <b>Reserva de emergência</b>.");
  });

  test("revisão de domingo vai para quem tem patrimônio e Telegram", async () => {
    const { t, userId, potId } = await setup();
    await t.run(async (c) => {
      await c.db.insert("potMovements", {
        userId, potId, type: "deposit", amountCents: 100, status: "suggested", source: "wish", createdAt: 1,
      });
      await c.db.insert("users", { email: "c@c.com", telegramId: "555" });
    });
    const r = await t.action(internal.patrimonio.telegram.sendWeeklyReviewNotice, { nowMs: NOW });
    expect(r).toEqual({ notified: 1 });
    const [msg] = sent("sendMessage");
    expect(msg.chat_id).toBe(Number(OWNER));
    expect(msg.text).toContain("1 transferência esperando confirmação");
  });

  test("foto mensal chama o patrimônio líquido", async () => {
    const { t } = await setup();
    await t.action(internal.patrimonio.telegram.monthlySnapshot, { nowMs: NOW });
    const snaps = await t.run((c) => c.db.query("netWorthSnapshots").collect());
    expect(snaps).toHaveLength(1);
  });
});
