// @ts-nocheck
/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import crons from "../../convex/crons";
import { buildDueNoticeMessage } from "../../convex/dueNotices";
import { payInvoiceWithAmountForUser } from "../../convex/invoices";
import { daysUntil, effectiveDueDate } from "../../convex/lib/dueDate";
import { listUpcomingForUser } from "../../convex/upcoming";
import { listByPeriodForUser } from "../../convex/transactions";
import { day, financeSetup } from "./financeFake";
import { installFakeGateKey } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const NOW = Date.UTC(2026, 2, 10, 11);

beforeEach(() => {
  installFakeGateKey();
  process.env.CONVEX_SITE_URL = "https://example.convex.site";
  process.env.MCP_CONSENT_URL = "https://example.com/mcp/consent";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete process.env.CONVEX_SITE_URL;
  delete process.env.MCP_CONSENT_URL;
});

async function setup() {
  const base = await financeSetup(modules);
  const upcoming = (days = 7, now = NOW) =>
    base.t.run((c) => listUpcomingForUser(c, base.userId, { days }, now));
  const cardTx = (extra = {}) =>
    base.insertTx({ isCredit: true, creditCardId: base.cardId, ...extra });
  return { ...base, upcoming, cardTx };
}

describe("vencimento efetivo", () => {
  const tx = {
    date: day(2026, 1, 31), competenceMonth: 2, competenceYear: 2026, isRecurring: false,
  };
  const card = { closingDay: 20, paymentDay: 5 };

  test("segue a ordem: gravado, fatura, competência, data", () => {
    const dueDate = day(2026, 2, 7);
    expect(effectiveDueDate({ ...tx, dueDate, isRecurring: true }, card)).toBe(dueDate);
    expect(effectiveDueDate({ ...tx, isRecurring: true }, card)).toBe(day(2026, 3, 5));
    expect(effectiveDueDate({ ...tx, isRecurring: true })).toBe(day(2026, 2, 28));
    expect(effectiveDueDate({ ...tx, installmentGroupId: "g" })).toBe(day(2026, 2, 28));
    expect(effectiveDueDate(tx)).toBe(tx.date);
  });

  test("conta os dias no fuso de São Paulo", () => {
    expect(daysUntil(day(2026, 3, 10), Date.UTC(2026, 2, 11, 2, 59))).toBe(0);
    expect(daysUntil(day(2026, 3, 10), Date.UTC(2026, 2, 11, 3))).toBe(-1);
    expect(daysUntil(day(2027, 1, 1), day(2026, 12, 31))).toBe(1);
  });

  test("a lista do mês já traz o vencimento pronto", async () => {
    const { t, userId, cardTx } = await setup();
    await cardTx();
    const [row] = await t.run((c) => listByPeriodForUser(c, userId, { month: 3, year: 2026 }));
    expect(row.effectiveDueDate).toBe(day(2026, 4, 5));
  });
});

describe("próximos vencimentos", () => {
  test("ordena vencidas e a vencer, com limite de dias e receitas à parte", async () => {
    const { insertTx, upcoming } = await setup();
    await insertTx({ name: "Limite", dueDate: day(2026, 3, 17) });
    await insertTx({ name: "Fora", dueDate: day(2026, 3, 18) });
    await insertTx({ name: "Antiga", date: day(2026, 1, 8), competenceMonth: 1 });
    await insertTx({ name: "Velha demais", date: day(2025, 11, 8), competenceMonth: 11, competenceYear: 2025 });
    await insertTx({ name: "Paga", status: "paid" });
    await insertTx({ name: "Hoje" });
    await insertTx({ name: "Salário", type: "income", date: day(2026, 3, 12) });
    const found = await upcoming();
    expect(found.payables.map((p) => [p.name, p.daysUntilDue])).toEqual([
      ["Antiga", -61], ["Hoje", 0], ["Limite", 7],
    ]);
    expect(found.receivables.map((p) => p.name)).toEqual(["Salário"]);
  });

  test("acha vencimento em mês diferente da competência", async () => {
    const { insertTx, upcoming } = await setup();
    await insertTx({ name: "Dezembro", dueDate: day(2027, 1, 2), date: day(2026, 12, 5), competenceMonth: 12 });
    await insertTx({ name: "Janeiro", dueDate: day(2026, 12, 31), date: day(2027, 1, 5), competenceMonth: 1, competenceYear: 2027 });
    const { payables } = await upcoming(3, day(2026, 12, 30));
    expect(payables.map((p) => p.name)).toEqual(["Janeiro", "Dezembro"]);
  });

  test("fatura vira uma linha com o que falta, nunca as compras", async () => {
    const { t, userId, cardId, cardTx, upcoming } = await setup();
    const february = { competenceMonth: 2, competenceYear: 2026 };
    await cardTx({ ...february, amountCents: 10000 });
    await cardTx({ ...february, amountCents: 2000, type: "income" });
    await t.run((c) =>
      payInvoiceWithAmountForUser(c, userId, { cardId, month: 2, year: 2026, amountCents: 3000 }, NOW),
    );
    const { payables, receivables } = await upcoming();
    expect(payables).toEqual([
      {
        kind: "invoice", cardId, name: "Nubank", month: 2, year: 2026, amountCents: 5000,
        dueDate: day(2026, 3, 5), daysUntilDue: -5, isOpen: false,
      },
    ]);
    expect(receivables).toEqual([]);
  });

  test("fatura aberta aparece marcada e a quitada some", async () => {
    const { t, cardTx, upcoming } = await setup();
    const id = await cardTx();
    expect((await upcoming(30)).payables).toMatchObject([{ month: 3, isOpen: true, amountCents: 1000 }]);
    await t.run((c) => c.db.patch(id, { status: "paid" }));
    expect((await upcoming(30)).payables).toEqual([]);
  });

  test("não mistura contas de outra pessoa, exige login e valida os dias", async () => {
    const { t, asUser, insertTx, upcoming } = await setup();
    const other = await t.run((c) => c.db.insert("users", { email: "x@x.com" }));
    await insertTx({ userId: other });
    expect((await upcoming()).payables).toEqual([]);
    expect(await t.query(api.upcoming.list, {})).toEqual({ payables: [], receivables: [] });
    await expect(asUser.query(api.upcoming.list, { days: 61 })).rejects.toThrow("0 a 60");
    await expect(upcoming(1.5)).rejects.toThrow("0 a 60");
  });
});

describe("aviso no Telegram", () => {
  let sent = [];
  let respond = () => Response.json({ ok: true });
  beforeEach(() => {
    sent = [];
    respond = () => Response.json({ ok: true });
    vi.stubGlobal("fetch", async (_url, init) => {
      const body = JSON.parse(String(init.body));
      sent.push(body);
      return respond(body);
    });
  });
  const run = (t, nowMs = NOW) => t.action(internal.dueNotices.sendDailyDueNotice, { nowMs });

  test("cron às 8h de São Paulo", () => {
    const cron = Object.values(crons.crons).find((c) => c.name === "dueNotices:sendDailyDueNotice");
    expect(cron.schedule).toEqual({ type: "daily", hourUTC: 11, minuteUTC: 0 });
  });

  test("uma mensagem com hoje, amanhã e vencido, sem repetir no dia", async () => {
    const { t, insertTx } = await setup();
    await insertTx({ name: "Luz <casa>" });
    await insertTx({ name: "Água", dueDate: day(2026, 3, 11) });
    await insertTx({ name: "Gás", dueDate: day(2026, 3, 7) });
    await insertTx({ name: "Silêncio", dueDate: day(2026, 3, 8) });
    await insertTx({ name: "Salário", type: "income" });
    expect(await run(t)).toEqual({ notified: 1, failed: 0 });
    expect(await run(t)).toEqual({ notified: 0, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(sent[0].chat_id).toBe(42);
    expect(sent[0].reply_markup).toBeUndefined();
    expect(sent[0].text).toContain(
      "<b>Vence hoje</b>\n• <b>Luz &lt;casa&gt;</b> · R$ 10,00\n\n" +
        "<b>Vence amanhã</b>\n• <b>Água</b> · R$ 10,00\n\n" +
        "<b>Vencido</b>\n• <b>Gás</b> · R$ 10,00 · há 3 dias",
    );
    expect(sent[0].text).not.toMatch(/Silêncio|Salário/);
  });

  test("vencido avisa só depois de 1, 3 e 7 dias", async () => {
    const { t, insertTx } = await setup();
    await insertTx({ dueDate: day(2026, 3, 10) });
    const notifiedAt = [];
    for (let late = 1; late <= 9; late++)
      if ((await run(t, Date.UTC(2026, 2, 10 + late, 11))).notified) notifiedAt.push(late);
    expect(notifiedAt).toEqual([1, 3, 7]);
  });

  test("sem nada, desligado ou sem Telegram não envia", async () => {
    const { t, asUser, userId, insertTx } = await setup();
    expect((await run(t)).notified).toBe(0);
    await insertTx();
    expect(await asUser.query(api.dueNotices.getSettings, {})).toEqual({ enabled: true, hasTelegram: true });
    await asUser.mutation(api.dueNotices.setEnabled, { enabled: false });
    expect((await run(t)).notified).toBe(0);
    await asUser.mutation(api.dueNotices.setEnabled, { enabled: true });
    await t.run((c) => c.db.patch(userId, { telegramId: undefined }));
    expect((await run(t)).notified).toBe(0);
    expect(sent).toEqual([]);
  });

  test.each([
    ["recusa", () => new Response("{}", { status: 403 })],
    ["queda", () => { throw new Error("rede"); }],
  ])("%s com uma pessoa não impede a outra nem vaza conteúdo, e pode tentar de novo", async (_name, fail) => {
    const { t, insertTx } = await setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const other = await t.run((c) => c.db.insert("users", { email: "x@x.com", telegramId: "43" }));
    await insertTx({ name: "Aluguel" });
    await insertTx({ name: "Outra", userId: other });
    respond = (body) => (body.chat_id === 42 ? fail() : Response.json({ ok: true }));
    expect(await run(t)).toEqual({ notified: 1, failed: 1 });
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Aluguel|10,00/);
    respond = () => Response.json({ ok: true });
    expect(await run(t)).toEqual({ notified: 1, failed: 0 });
    expect(sent.map((m) => m.chat_id)).toEqual([42, 43, 42]);
  });

  test("fatura aberta, link e lista longa", () => {
    const invoice = {
      kind: "invoice", cardId: "c", name: "Nubank", month: 3, year: 2026, amountCents: 123456,
      dueDate: NOW, daysUntilDue: 0, isOpen: true,
    };
    expect(buildDueNoticeMessage([invoice], "https://app.test")).toBe(
      "<b>Vence hoje</b>\n• <b>Fatura Nubank 03/2026</b> · R$ 1.234,56 · valor até agora\n\n" +
        '<a href="https://app.test">Abrir o Tucano</a>',
    );
    expect(buildDueNoticeMessage(Array(12).fill(invoice))).toContain("e mais 2");
    expect(buildDueNoticeMessage([{ ...invoice, daysUntilDue: 2 }])).toBeNull();
  });
});

describe("MCP dos vencimentos", () => {
  test("lista em reais e muda a preferência", async () => {
    const { mcp, insertTx, t, userId } = await setup();
    const now = Date.now();
    const [year, month] = new Date(now).toISOString().split("-").map(Number);
    await insertTx({ name: "Luz", amountCents: 12345, dueDate: now, competenceMonth: month, competenceYear: year });
    const listed = await mcp("list_upcoming");
    expect(listed.data).toMatchObject({
      days: 7, totalToPay: 123.45, totalToReceive: 0, toReceive: [],
      toPay: [{ kind: "conta", name: "Luz", amount: 123.45, daysUntilDue: 0, overdue: false }],
    });
    expect((await mcp("list_upcoming", { days: 99 })).isError).toBe(true);
    expect((await mcp("get_due_notice")).data).toEqual({ enabled: true, telegramLinked: true });
    expect((await mcp("set_due_notice", { enabled: false })).data.enabled).toBe(false);
    expect((await t.run((c) => c.db.get(userId))).dueNoticeEnabled).toBe(false);
  });
});
