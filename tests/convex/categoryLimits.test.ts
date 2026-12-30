// @ts-nocheck
/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { buildLimitMessage, getLimitForUser, listLimitsForUser } from "../../convex/categoryLimits";
import { day, financeSetup } from "./financeFake";
import { installFakeGateKey } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const MARCH = { month: 3, year: 2026 };
let sent = [];
let ok = true;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(day(2026, 3, 25));
  installFakeGateKey();
  process.env.CONVEX_SITE_URL = "https://example.convex.site";
  process.env.MCP_CONSENT_URL = "https://example.com/mcp/consent";
  sent = [];
  ok = true;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function setup(limitCents = 60000) {
  const base = await financeSetup(modules);
  const { t, userId, asUser, categoryId, cardId } = base;
  const gatekeyFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (url, init) => {
    if (!String(url).includes("api.telegram.org")) return gatekeyFetch(url, init);
    sent.push(JSON.parse(String(init.body)).text);
    return ok ? Response.json({ ok: true }) : new Response("{}", { status: 500 });
  });
  const setLimit = (value) => asUser.mutation(api.categoryLimits.set, { categoryId, limitCents: value });
  if (limitCents) await setLimit(limitCents);
  const add = async (amountCents, extra = {}) => {
    const id = await asUser.mutation(api.transactions.addTransaction, {
      type: "expense", name: "Pizza", amountCents, date: day(2026, 3, 25), categoryId, status: "paid",
      isCredit: false, isRecurring: false, includeInStats: true, ...extra,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    return id;
  };
  const usage = (period = MARCH) => t.run((c) => getLimitForUser(c, userId, categoryId, period));
  const list = (period = MARCH) => t.run((c) => listLimitsForUser(c, userId, period));
  return { ...base, setLimit, add, usage, list, onCard: { isCredit: true, creditCardId: cardId, status: "pending" } };
}

describe("mês do gasto", () => {
  test("cartão conta no mês da compra, mesmo depois do fechamento", async () => {
    const { add, usage, onCard, all } = await setup();
    await add(8000, onCard);
    expect((await all())[0].competenceMonth).toBe(4);
    expect((await usage()).spentCents).toBe(8000);
    expect((await usage({ month: 4, year: 2026 })).usedCents).toBe(0);
  });

  test("parcelas contam uma por mês e viram o ano", async () => {
    const { add, usage, onCard } = await setup();
    await add(120000, { ...onCard, installments: 12 });
    expect(await usage()).toMatchObject({ spentCents: 10000, committedCents: 0 });
    expect(await usage({ month: 4, year: 2026 })).toMatchObject({ spentCents: 0, committedCents: 10000 });
    expect((await usage({ month: 2, year: 2027 })).usedCents).toBe(10000);
    expect((await usage({ month: 3, year: 2027 })).usedCents).toBe(0);
  });

  test("conta fixa ocupa todo mês antes de ser paga, no cartão ou não", async () => {
    const { add, usage, onCard } = await setup();
    await add(3000, { isRecurring: true, status: "pending" });
    await add(2000, { ...onCard, isRecurring: true });
    expect((await usage()).committedCents).toBe(5000);
    expect((await usage({ month: 5, year: 2026 })).committedCents).toBe(5000);
  });

  test("ignora receita, fora das estatísticas e outra pessoa", async () => {
    const { add, usage, insertTx, t, categoryId } = await setup();
    await add(100, { type: "income" });
    await add(100, { includeInStats: false });
    const other = await t.run((c) => c.db.insert("users", { email: "x@x.com" }));
    await insertTx({ userId: other, categoryId });
    expect((await usage()).usedCents).toBe(0);
  });
});

describe("limite", () => {
  test("vale do mês atual em diante, guarda histórico e recomeça igual", async () => {
    const { setLimit, usage, list, all } = await setup();
    await setLimit(60000);
    expect(await all("categoryLimitChanges")).toHaveLength(1);
    vi.setSystemTime(day(2026, 5, 2));
    await setLimit(50000);
    await setLimit(40000);
    expect((await usage({ month: 2, year: 2026 })).limitCents).toBeNull();
    expect((await usage({ month: 4, year: 2026 })).limitCents).toBe(60000);
    expect((await usage({ month: 5, year: 2026 })).limitCents).toBe(40000);
    await setLimit(null);
    expect(await list({ month: 5, year: 2026 })).toEqual([]);
    expect(await list({ month: 4, year: 2026 })).toHaveLength(1);
    expect((await usage()).history.map((h) => h.limitCents)).toEqual([null, 40000, 50000, 60000]);
  });

  test("ordena pela mais perto de estourar", async () => {
    const { t, userId, asUser, add, list } = await setup();
    const other = await t.run((c) =>
      c.db.insert("categories", { userId, name: "Lazer", type: "all", isActive: true, createdAt: 1 }));
    await asUser.mutation(api.categoryLimits.set, { categoryId: other, limitCents: 1000 });
    await add(30000);
    await add(700, { categoryId: other });
    expect((await list()).map((l) => [l.name, l.remainingCents])).toEqual([["Lazer", 300], ["Mercado", 30000]]);
  });

  test("recusa valor inválido, receita e categoria de outra pessoa", async () => {
    const { t, asUser, setLimit } = await setup(0);
    await expect(setLimit(0)).rejects.toThrow("maior que zero");
    await expect(setLimit(1.5)).rejects.toThrow("maior que zero");
    const income = await asUser.mutation(api.categories.create, { name: "Salário", type: "income" });
    await expect(asUser.mutation(api.categoryLimits.set, { categoryId: income, limitCents: 1 })).rejects.toThrow("despesa ou geral");
    const foreign = await t.run(async (c) => {
      const userId = await c.db.insert("users", { email: "x@x.com" });
      return await c.db.insert("categories", { userId, name: "X", type: "expense", isActive: true, createdAt: 1 });
    });
    await expect(asUser.mutation(api.categoryLimits.set, { categoryId: foreign, limitCents: 1 })).rejects.toThrow("não encontrada");
    await expect(asUser.query(api.categoryLimits.get, { categoryId: foreign, ...MARCH })).rejects.toThrow("não encontrada");
  });
});

describe("aviso no Telegram", () => {
  test("avisa aos 80% e ao passar, uma vez cada", async () => {
    const { add } = await setup();
    await add(47999);
    expect(sent).toEqual([]);
    await add(1);
    await add(12000);
    expect(sent).toEqual(["<b>Mercado: 80% do limite</b>\nR$ 480,00 de R$ 600,00. Restam R$ 120,00 até dia 31."]);
    await add(5000);
    await add(5000);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe("<b>Mercado passou do limite</b>\nR$ 650,00 de R$ 600,00. R$ 50,00 acima.");
  });

  test("estouro direto manda uma mensagem só e o mês seguinte volta a avisar", async () => {
    const { add } = await setup();
    const id = await add(70000);
    expect(id).toBeTruthy();
    expect(sent).toHaveLength(1);
    vi.setSystemTime(day(2026, 4, 2));
    await add(70000, { date: day(2026, 4, 2) });
    expect(sent).toHaveLength(2);
  });

  test("conta fixa sozinha não avisa na virada; o gasto novo avisa", async () => {
    const { t, add } = await setup(10000);
    await add(9000, { isRecurring: true, status: "pending" });
    expect(sent).toHaveLength(1);
    vi.setSystemTime(day(2026, 4, 1));
    await t.mutation(internal.recurring.generateUpcoming, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent).toHaveLength(1);
    await add(100, { date: day(2026, 4, 1) });
    expect(sent).toHaveLength(2);
  });

  test("aumentar o valor avisa; reduzir ou lançar em outro mês, não", async () => {
    const { asUser, add, t } = await setup();
    await add(70000, { date: day(2026, 2, 10) });
    const id = await add(10000);
    expect(sent).toEqual([]);
    await asUser.mutation(api.transactions.editTransaction, { id, amountCents: 50000 });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(sent).toHaveLength(1);
  });

  test("falha no envio libera o próximo gasto a avisar", async () => {
    const { add, all } = await setup();
    vi.spyOn(console, "error").mockImplementation(() => {});
    ok = false;
    await add(50000);
    expect(await all("categoryLimitNotices")).toEqual([]);
    ok = true;
    await add(100);
    expect(sent).toHaveLength(2);
  });

  test("sem Telegram ou sem limite não envia", async () => {
    const { t, userId, add, setLimit } = await setup();
    await t.run((c) => c.db.patch(userId, { telegramId: undefined }));
    await add(90000);
    await t.run((c) => c.db.patch(userId, { telegramId: "42" }));
    await setLimit(null);
    await add(90000);
    expect(sent).toEqual([]);
  });

  test("parcelado diz até quando vai e escapa o texto", () => {
    const text = buildLimitMessage(
      { category: "A&B", limitCents: 10000, usedCents: 9000,
        expense: { name: "Tênis <x>", amountCents: 60000, date: day(2026, 11, 3), installments: 6 } },
      { month: 11, year: 2026 },
    );
    expect(text).toContain("A&amp;B: 90%");
    expect(text).toContain("até dia 30.");
    expect(text).toContain("Tênis &lt;x&gt;: R$ 100,00 por mês até abril de 2027.");
  });
});

test("MCP define, lista, detalha e tira o limite", async () => {
  vi.useRealTimers();
  const { mcp, asUser, categoryId } = await setup(0);
  await asUser.mutation(api.transactions.addTransaction, {
    type: "expense", name: "Feira", amountCents: 2550, date: Date.now(), categoryId, status: "paid",
    isCredit: false, isRecurring: false, includeInStats: true,
  });
  expect((await mcp("set_category_limit", { category: "merc", limit: 100 })).data).toMatchObject({ limit: 100, used: 25.5, remaining: 74.5 });
  expect((await mcp("list_category_limits")).data.limits).toMatchObject([{ category: "Mercado", percent: 25 }]);
  expect((await mcp("get_category_limit", { category: "Mercado" })).data.entries).toMatchObject([{ name: "Feira", amount: 25.5 }]);
  expect((await mcp("set_category_limit", { category: "Mercado", limit: 0 })).data.limit).toBeNull();
  expect((await mcp("set_category_limit", { category: "Mercado", limit: -1 })).isError).toBe(true);
});

test("editar item de compra grava nome e unidade", async () => {
  const { t, userId, asUser } = await setup(0);
  const listId = await t.run((c) => c.db.insert("shoppingLists", {
    userId, name: "Feira", ...MARCH, budgetCents: 0, totalCents: 100, status: "active", createdAt: 1 }));
  const id = await t.run((c) => c.db.insert("shoppingItems", {
    listId, userId, name: "Aroz", unit: "un", quantity: 1, unitPriceCents: 100, totalCents: 100, isPurchased: false, createdAt: 1 }));
  await asUser.mutation(api.shoppingItems.updateItem, { id, name: " Arroz ", unit: "kg" });
  expect(await t.run((c) => c.db.get(id))).toMatchObject({ name: "Arroz", unit: "kg", totalCents: 100 });
  await expect(asUser.mutation(api.shoppingItems.updateItem, { id, name: " " })).rejects.toThrow("Informe o nome");
});
