// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { localParts, monthStartMs } from "../../convex/patrimonio/gameClock";
import { asGateKeyUser } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "s@test.dev" }));
  return { t, userId, as: await asGateKeyUser(t, userId) };
}

function expense(userId, amountCents, year, month) {
  return {
    userId, type: "expense", name: "Gasto", amountCents, date: Date.UTC(year, month - 1, 10),
    status: "paid", isCredit: false, isRecurring: false, includeInStats: true,
    competenceMonth: month, competenceYear: year, createdAt: 1,
  };
}

describe("gameClock", () => {
  test("partes locais em São Paulo", () => {
    const ms = Date.UTC(2026, 11, 14, 2, 30);
    expect(localParts(ms)).toMatchObject({ year: 2026, month: 12, day: 13, hour: 23, weekday: 0 });
  });

  test("início do mês local", () => {
    const ms = Date.UTC(2026, 11, 1, 2, 0);
    expect(monthStartMs(ms)).toBe(Date.UTC(2026, 10, 1, 3, 0));
  });
});

describe("configurações do Patrimônio", () => {
  test("padrões antes de ele definir", async () => {
    const { as } = await setup();
    const s = await as.query(api.patrimonio.settings.getSettings, {});
    expect(s).toEqual({
      funBudgetCents: 0, scrollMaxCents: 0, reserveMonths: 6, essentialMonthlyCents: 0,
      avgMonthlySpendCents: 0, reserveBasis: "average", reserveTargetCents: 0,
    });
  });

  test("gasto médio dos últimos 3 meses fechados e alvo da reserva", async () => {
    const { t, userId, as } = await setup();
    const now = Date.now();
    const p = localParts(now);
    const back = (n) => {
      const d = new Date(Date.UTC(p.year, p.month - 1 - n, 1));
      return [d.getUTCFullYear(), d.getUTCMonth() + 1];
    };
    await t.run(async (c) => {
      await c.db.insert("transactions", expense(userId, 300000, ...back(1)));
      await c.db.insert("transactions", expense(userId, 100000, ...back(2)));
      await c.db.insert("transactions", { ...expense(userId, 999999, ...back(3)), includeInStats: false });
      await c.db.insert("transactions", expense(userId, 50000, ...back(0)));
    });
    const s = await as.query(api.patrimonio.settings.getSettings, {});
    expect(s.avgMonthlySpendCents).toBe(200000);
    expect(s.reserveTargetCents).toBe(1200000);
  });

  test("atualiza só o que veio e valida", async () => {
    const { as } = await setup();
    const s = await as.mutation(api.patrimonio.settings.updateSettings, { funBudgetCents: 40000 });
    expect(s).toMatchObject({ funBudgetCents: 40000, scrollMaxCents: 0, reserveMonths: 6 });
    const s2 = await as.mutation(api.patrimonio.settings.updateSettings, { scrollMaxCents: 15000, reserveMonths: 8 });
    expect(s2).toMatchObject({ funBudgetCents: 40000, scrollMaxCents: 15000, reserveMonths: 8 });
    await expect(as.mutation(api.patrimonio.settings.updateSettings, { reserveMonths: 0 })).rejects.toThrow(/meses/);
    await expect(as.mutation(api.patrimonio.settings.updateSettings, { funBudgetCents: -1 })).rejects.toThrow(/verba/i);
    await expect(as.mutation(api.patrimonio.settings.updateSettings, { scrollMaxCents: 50000 })).rejects.toThrow(/pergaminho/i);
  });
});

describe("custo básico do mês", () => {
  test("com custo básico, a reserva usa ele e não o gasto médio", async () => {
    const { t, userId, as } = await setup();
    const now = Date.now();
    const p = localParts(now);
    const d = new Date(Date.UTC(p.year, p.month - 2, 1));
    await t.run((c) => c.db.insert("transactions", expense(userId, 900000, d.getUTCFullYear(), d.getUTCMonth() + 1)));
    const s = await as.mutation(api.patrimonio.settings.updateSettings, { essentialMonthlyCents: 192000 });
    expect(s).toMatchObject({ essentialMonthlyCents: 192000, reserveBasis: "essential", reserveTargetCents: 1152000 });
    const pots = await as.query(api.patrimonio.pots.list, {});
    expect(pots.find((x) => x.kind === "emergency").targetCents).toBe(1152000);
  });

  test("zero volta ao gasto médio e valor negativo é recusado", async () => {
    const { as } = await setup();
    await as.mutation(api.patrimonio.settings.updateSettings, { essentialMonthlyCents: 100000 });
    const s = await as.mutation(api.patrimonio.settings.updateSettings, { essentialMonthlyCents: 0 });
    expect(s.reserveBasis).toBe("average");
    await expect(as.mutation(api.patrimonio.settings.updateSettings, { essentialMonthlyCents: -1 })).rejects.toThrow();
  });
});
