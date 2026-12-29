// @ts-nocheck
/// <reference types="vite/client" />
import { beforeEach, describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import { installFakeGateKey } from "./gatekeyFake";
import { financeSetup } from "./financeFake";

const modules = import.meta.glob("../../convex/**/*.ts");
beforeEach(() => installFakeGateKey());

const load = (s) => s.asUser.query(api.dashboard.getDashboardData, { month: 6, year: 2026 });

async function addList(s, month, items, extra = {}) {
  return await s.t.run(async (c) => {
    const listId = await c.db.insert("shoppingLists", {
      userId: s.userId, name: "Lista", month, year: 2026, budgetCents: 0, totalCents: 0, status: "completed", createdAt: 1, ...extra,
    });
    for (const item of items)
      await c.db.insert("shoppingItems", {
        userId: s.userId, listId, name: "Arroz", unit: "un", quantity: 1, unitPriceCents: 1000, totalCents: 1000,
        isPurchased: true, createdAt: 1, ...item,
      });
    return listId;
  });
}

const newProduct = (s) =>
  s.t.run((c) =>
    c.db.insert("productCatalog", {
      userId: s.userId, name: "Arroz", nameLower: "arroz", defaultUnit: "un", lastPriceCents: 1000, priceHistory: [],
      createdAt: 1, updatedAt: 1,
    }),
  );

describe("painel", () => {
  test("média usa só os 3 meses anteriores e ignora mês vazio", async () => {
    const s = await financeSetup(modules);
    await s.insertTx({ competenceMonth: 5, amountCents: 1000, status: "paid" });
    await s.insertTx({ competenceMonth: 3, amountCents: 3000, status: "paid" });
    await s.insertTx({ competenceMonth: 2, amountCents: 90000, status: "paid" });
    await s.insertTx({ competenceMonth: 6, amountCents: 500 });
    const d = await load(s);
    expect(d.overview.previous3MonthsAvg).toEqual({ income: 0, expense: 2000, balance: -2000 });
  });

  test("saldo é o realizado, previsto vem junto e fora do resumo não conta", async () => {
    const s = await financeSetup(modules);
    await s.insertTx({ competenceMonth: 6, type: "income", status: "paid", amountCents: 5000 });
    await s.insertTx({ competenceMonth: 6, amountCents: 2000 });
    await s.insertTx({ competenceMonth: 6, amountCents: 700, status: "paid", includeInStats: false });
    const d = await load(s);
    expect(d.overview.currentMonth).toEqual({ income: 5000, expense: 2000, balance: 5000, pending: 2000, forecast: 3000 });
    expect(d.balanceHistory.at(-1).balanceCents).toBe(5000);
  });

  test("categorias: só despesas do mês que entram no resumo", async () => {
    const s = await financeSetup(modules);
    const categoryId = s.categoryId;
    await s.insertTx({ categoryId, competenceMonth: 6, amountCents: 1000 });
    await s.insertTx({ categoryId, competenceMonth: 5, amountCents: 1000 });
    await s.insertTx({ categoryId, competenceMonth: 6, amountCents: 1000, type: "income" });
    await s.insertTx({ categoryId, competenceMonth: 6, amountCents: 1000, includeInStats: false });
    const d = await load(s);
    expect(d.spendingByCategory).toMatchObject([{ name: "Mercado", amountCents: 1000, count: 1, percentageOfTotal: 100 }]);
  });

  test("preço médio inclui o mês atual", async () => {
    const s = await financeSetup(modules);
    await addList(s, 6, [{ unitPriceCents: 800 }, { unitPriceCents: 1200 }]);
    const d = await load(s);
    expect(d.priceEvolution.avgPriceHistory.at(-1)).toEqual({ month: 6, year: 2026, avgPrice: 1000 });
    expect(d.priceEvolution.avgPriceHistory).toHaveLength(6);
  });

  test("itens recorrentes contam meses diferentes dentro dos últimos 6", async () => {
    const s = await financeSetup(modules);
    const catalogItemId = await newProduct(s);
    const bought = { catalogItemId, totalCents: 1200 };
    await addList(s, 6, [bought, bought]);
    await addList(s, 5, [bought]);
    await addList(s, 4, [{ ...bought, isPurchased: false }], { status: "active" });
    expect((await load(s)).recurringItems).toEqual([]);
    await addList(s, 1, [bought]);
    await addList(s, 12, [bought], { year: 2025 });
    expect((await load(s)).recurringItems).toMatchObject([
      { name: "Arroz", purchasedInLast6Months: 3, boughtThisMonth: true, avgMonthlySpendCents: 800 },
    ]);
  });
});
