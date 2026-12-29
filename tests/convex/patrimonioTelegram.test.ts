// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import crons from "../../convex/crons";
import {
  buildDueWishesMessage,
  buildReleaseMessage,
  buildWeeklyReviewMessage,
  escapeHtml,
  formatCents,
} from "../../convex/patrimonio/telegram";

const OWNER = "777";
process.env.TELEGRAM_WEBHOOK_SECRET = OWNER;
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

describe("mensagens", () => {
  test("formatCents e escapeHtml", () => {
    expect(formatCents(30000)).toBe("R$ 300,00");
    expect(formatCents(123456789)).toBe("R$ 1.234.567,89");
    expect(formatCents(5)).toBe("R$ 0,05");
    expect(escapeHtml("<a & b>")).toBe("&lt;a &amp; b&gt;");
  });

  test("vontades vencidas viram aviso sem botões", () => {
    const text = buildDueWishesMessage(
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
        "Ainda quer? Decida pelo Claude ou na aba Patrimônio.",
    );
  });

  test("uma vontade só usa singular", () => {
    const text = buildDueWishesMessage(
      [{ id: "w1", name: "Livro", amountCents: 8000, trigger: "outro", createdAt: NOW - 1000 }],
      NOW,
    );
    expect(text.startsWith("<b>1 vontade venceu hoje</b>")).toBe(true);
    expect(text).toContain("Guardado hoje · gatilho: outro");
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

describe("webhook sem botões", () => {
  test("toque em botão antigo não muda nada", async () => {
    const { t, wishId } = await setup();
    const res = await callback(t, `w:b:${wishId}`);
    expect(res.status).toBe(200);
    expect(calls).toEqual([]);
    expect((await t.run((c) => c.db.get(wishId))).status).toBe("due");
  });

  test("token secreto errado é recusado", async () => {
    const { t } = await setup();
    const res = await callback(t, "w:b:x", { header: "outro" });
    expect(res.status).toBe(401);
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
    expect(msg.reply_markup).toBeUndefined();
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
