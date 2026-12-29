// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import {
  computeNetWorthParts,
  getNetWorthForUser,
  manageInvestmentForUser,
  manageLoanForUser,
  updateBalancesForUser,
} from "../../convex/patrimonio/netWorth";
import { asGateKeyUser, installFakeGateKey } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");

const NOW = Date.UTC(2026, 11, 12, 15);

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "a@a.com" }));
  return { t, userId };
}

async function tx(t, userId, year, month, amountCents, extra = {}) {
  await t.run((c) =>
    c.db.insert("transactions", {
      userId, type: "expense", name: "x", amountCents, date: 1, status: "pending",
      isCredit: false, isRecurring: false, includeInStats: true,
      competenceMonth: month, competenceYear: year, createdAt: 1, ...extra,
    }),
  );
}

async function pot(t, userId, status, balanceCents) {
  await t.run((c) =>
    c.db.insert("savingsPots", {
      userId, name: "P", kind: "goal", status, targetCents: 1, balanceCents,
      builtMaxCents: balanceCents, createdAt: 1, updatedAt: 1,
    }),
  );
}

describe("investimentos e empréstimos", () => {
  test("cria, edita e desativa investimento", async () => {
    const { t, userId } = await setup();
    const { id } = await t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "CDB", kind: "fixed_income", institution: "Banco", balanceCents: 1000 }, NOW));
    await t.run((c) => manageInvestmentForUser(c, userId, { action: "update", id, balanceCents: 2000, name: "CDB 2" }, NOW + 5));
    expect(await t.run((c) => c.db.get(id))).toMatchObject({ name: "CDB 2", balanceCents: 2000, isActive: true, institution: "Banco", updatedAt: NOW + 5 });
    await t.run((c) => manageInvestmentForUser(c, userId, { action: "deactivate", id }, NOW));
    expect((await t.run((c) => c.db.get(id))).isActive).toBe(false);
  });

  test("conta corrente é um investimento do tipo checking; criar exige nome, tipo e saldo não negativo", async () => {
    const { t, userId } = await setup();
    await t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "Nubank", kind: "checking", balanceCents: 500 }, NOW));
    await expect(t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: " ", kind: "other", balanceCents: 0 }, NOW))).rejects.toThrow(/nome/);
    await expect(t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "A", kind: "other", balanceCents: -1 }, NOW))).rejects.toThrow(/saldo/);
    await expect(t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "A" }, NOW))).rejects.toThrow(/tipo/);
  });

  test("cria, edita e desativa empréstimo", async () => {
    const { t, userId } = await setup();
    const { id } = await t.run((c) => manageLoanForUser(c, userId, { action: "create", name: "Carro", lender: "Banco", balanceCents: 90000, monthlyPaymentCents: 3000, remainingInstallments: 30 }, NOW));
    await t.run((c) => manageLoanForUser(c, userId, { action: "update", id, balanceCents: 87000, remainingInstallments: 29 }, NOW));
    expect(await t.run((c) => c.db.get(id))).toMatchObject({ balanceCents: 87000, remainingInstallments: 29, monthlyPaymentCents: 3000 });
    await t.run((c) => manageLoanForUser(c, userId, { action: "deactivate", id }, NOW));
    expect((await t.run((c) => c.db.get(id))).isActive).toBe(false);
  });

  test("não mexe em item de outra pessoa", async () => {
    const { t, userId } = await setup();
    const other = await t.run((c) => c.db.insert("users", { email: "b@b.com" }));
    const { id } = await t.run((c) => manageInvestmentForUser(c, other, { action: "create", name: "X", kind: "other", balanceCents: 1 }, NOW));
    await expect(t.run((c) => manageInvestmentForUser(c, userId, { action: "deactivate", id }, NOW))).rejects.toThrow(/não encontrado/);
  });
});

describe("updateBalances", () => {
  test("atualiza vários saldos e dá XP uma vez por semana", async () => {
    const { t, userId } = await setup();
    const a = (await t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "A", kind: "other", balanceCents: 1 }, NOW))).id;
    const b = (await t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "B", kind: "checking", balanceCents: 1 }, NOW))).id;
    const l = (await t.run((c) => manageLoanForUser(c, userId, { action: "create", name: "L", balanceCents: 100 }, NOW))).id;
    const r = await t.run((c) => updateBalancesForUser(c, userId, { investments: [{ id: a, balanceCents: 500 }, { id: b, balanceCents: 700 }], loans: [{ id: l, balanceCents: 80 }] }, NOW));
    expect(r).toMatchObject({ updated: 3, xpAwarded: 10 });
    expect(await t.run((c) => c.db.get(a))).toMatchObject({ balanceCents: 500, updatedAt: NOW });
    expect((await t.run((c) => c.db.get(l))).balanceCents).toBe(80);
    const again = await t.run((c) => updateBalancesForUser(c, userId, { investments: [{ id: a, balanceCents: 600 }], loans: [] }, NOW + 3600e3));
    expect(again.xpAwarded).toBe(0);
    const ev = await t.run((c) => c.db.query("xpEvents").collect());
    expect(ev.map((e) => e.refId)).toEqual(["balances:2026-12-06"]);
  });

  test("tudo ou nada: id de outro usuário ou saldo negativo não grava nada", async () => {
    const { t, userId } = await setup();
    const other = await t.run((c) => c.db.insert("users", { email: "b@b.com" }));
    const mine = (await t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "A", kind: "other", balanceCents: 1 }, NOW))).id;
    const theirs = (await t.run((c) => manageInvestmentForUser(c, other, { action: "create", name: "B", kind: "other", balanceCents: 1 }, NOW))).id;
    await expect(t.run((c) => updateBalancesForUser(c, userId, { investments: [{ id: mine, balanceCents: 9 }, { id: theirs, balanceCents: 9 }], loans: [] }, NOW))).rejects.toThrow(/não encontrado/);
    await expect(t.run((c) => updateBalancesForUser(c, userId, { investments: [{ id: mine, balanceCents: -9 }], loans: [] }, NOW))).rejects.toThrow(/saldo/);
    expect((await t.run((c) => c.db.get(mine))).balanceCents).toBe(1);
  });

  test("lista vazia é recusada", async () => {
    const { t, userId } = await setup();
    await expect(t.run((c) => updateBalancesForUser(c, userId, { investments: [], loans: [] }, NOW))).rejects.toThrow(/nenhum/i);
  });
});

describe("patrimônio líquido", () => {
  test("soma potes, investimentos e conta; subtrai faturas, parcelas e empréstimos", async () => {
    const { t, userId } = await setup();
    await pot(t, userId, "active", 10000);
    await pot(t, userId, "completed", 5000);
    await pot(t, userId, "queued", 1000);
    await pot(t, userId, "archived", 99999);
    await t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "CDB", kind: "fixed_income", balanceCents: 20000 }, NOW));
    await t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "Conta", kind: "checking", balanceCents: 3000 }, NOW));
    const off = (await t.run((c) => manageInvestmentForUser(c, userId, { action: "create", name: "Velho", kind: "other", balanceCents: 7777 }, NOW))).id;
    await t.run((c) => manageInvestmentForUser(c, userId, { action: "deactivate", id: off }, NOW));
    await t.run((c) => manageLoanForUser(c, userId, { action: "create", name: "Carro", balanceCents: 4000 }, NOW));
    await tx(t, userId, 2026, 12, 1500, { isCredit: true });
    await tx(t, userId, 2026, 11, 500, { isCredit: true });
    await tx(t, userId, 2026, 12, 9999, { isCredit: true, status: "paid" });
    await tx(t, userId, 2026, 12, 8888);
    await tx(t, userId, 2027, 1, 700, { isCredit: true, installmentGroupId: "g", installmentNumber: 2, totalInstallments: 3 });
    await tx(t, userId, 2027, 2, 700, { isCredit: true, installmentGroupId: "g", installmentNumber: 3, totalInstallments: 3 });
    await tx(t, userId, 2027, 1, 4444, { isCredit: true, isRecurring: true });
    await t.run((c) => c.db.insert("transactions", { userId, type: "income", name: "i", amountCents: 5555, date: 1, status: "pending", isCredit: false, isRecurring: false, includeInStats: true, competenceMonth: 12, competenceYear: 2026, createdAt: 1 }));
    const parts = await t.run((c) => computeNetWorthParts(c, userId, NOW));
    expect(parts).toEqual({ pots: 16000, investments: 20000, checking: 3000, openInvoices: 2000, futureInstallments: 1400, loans: 4000 });
    const view = await t.run((c) => getNetWorthForUser(c, userId, NOW));
    expect(view).toMatchObject({ assetsCents: 39000, debtsCents: 7400, netCents: 31600 });
    expect(view.breakdown.openInvoicesCents).toBe(2000);
    expect(view.investments.map((i) => i.name).sort()).toEqual(["CDB", "Conta"]);
    expect(view.loans).toHaveLength(1);
  });

  test("histórico vem dos snapshots em ordem", async () => {
    const { t, userId } = await setup();
    for (const [year, month, netCents] of [[2026, 11, 300], [2026, 9, 100], [2026, 10, 200]]) {
      await t.run((c) => c.db.insert("netWorthSnapshots", { userId, year, month, potsCents: 0, investmentsCents: 0, checkingCents: 0, openInvoicesCents: 0, futureInstallmentsCents: 0, loansCents: 0, assetsCents: 0, debtsCents: 0, netCents, createdAt: 1 }));
    }
    const view = await t.run((c) => getNetWorthForUser(c, userId, NOW));
    expect(view.history).toEqual([
      { year: 2026, month: 9, netCents: 100 },
      { year: 2026, month: 10, netCents: 200 },
      { year: 2026, month: 11, netCents: 300 },
    ]);
  });
});

describe("takeMonthlySnapshot", () => {
  test("grava o mês anterior só de quem tem dados e é idempotente", async () => {
    const { t, userId } = await setup();
    await t.run((c) => c.db.insert("users", { email: "vazio@a.com" }));
    await pot(t, userId, "active", 10000);
    await t.run((c) => manageLoanForUser(c, userId, { action: "create", name: "L", balanceCents: 4000 }, NOW));
    const first = Date.UTC(2027, 0, 1, 12);
    await t.mutation(internal.patrimonio.netWorth.takeMonthlySnapshot, { nowMs: first });
    await t.mutation(internal.patrimonio.netWorth.takeMonthlySnapshot, { nowMs: first });
    const snaps = await t.run((c) => c.db.query("netWorthSnapshots").collect());
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ userId, year: 2026, month: 12, potsCents: 10000, loansCents: 4000, assetsCents: 10000, debtsCents: 4000, netCents: 6000 });
  });
});

describe("funções públicas", () => {
  test("usam o usuário da sessão", async () => {
    installFakeGateKey();
    const { t, userId } = await setup();
    const asUser = await asGateKeyUser(t, userId);
    const inv = await asUser.mutation(api.patrimonio.netWorth.manageInvestment, { action: "create", name: "Conta", kind: "checking", balanceCents: 1000 });
    const loan = await asUser.mutation(api.patrimonio.netWorth.manageLoan, { action: "create", name: "L", balanceCents: 300 });
    await asUser.mutation(api.patrimonio.netWorth.updateBalances, { investments: [{ id: inv.id, balanceCents: 2000 }], loans: [{ id: loan.id, balanceCents: 200 }] });
    const view = await asUser.query(api.patrimonio.netWorth.getNetWorth, {});
    expect(view).toMatchObject({ netCents: 1800 });
  });
});

describe("faturas em aberto com pagamento parcial", () => {
  test("desconta o parcial e o estorno; quitação antiga não desconta de novo", async () => {
    const { t, userId } = await setup();
    const creditCardId = await t.run((c) =>
      c.db.insert("creditCards", { userId, name: "Nu", closingDay: 10, paymentDay: 20, isEnabled: true, createdAt: 1 }),
    );
    const card = { isCredit: true, creditCardId };
    const settled = await t.run((c) =>
      c.db.insert("transactions", {
        userId, type: "expense", name: "antiga", amountCents: 700, date: 1, status: "paid", ...card,
        isRecurring: false, includeInStats: true, competenceMonth: 11, competenceYear: 2026, createdAt: 1,
      }),
    );
    await tx(t, userId, 2026, 11, 2000, card);
    await tx(t, userId, 2026, 12, 10000, card);
    await tx(t, userId, 2026, 12, 1000, { ...card, type: "income" });
    await tx(t, userId, 2027, 1, 5000, { ...card, installmentGroupId: "p", totalInstallments: 3 });
    const pay = (year, month, amountCents, settledIds = []) =>
      t.run((c) =>
        c.db.insert("invoicePayments", { userId, creditCardId, year, month, amountCents, paidAt: 1, settledIds, createdAt: 1 }),
      );
    await pay(2026, 11, 700, [settled]);
    await pay(2026, 12, 4000);
    await pay(2027, 1, 1500);
    const parts = await t.run((c) => computeNetWorthParts(c, userId, NOW));
    expect(parts.openInvoices).toBe(7000);
    expect(parts.futureInstallments).toBe(3500);
  });
});
