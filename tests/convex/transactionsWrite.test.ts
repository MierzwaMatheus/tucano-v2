// @ts-nocheck
/// <reference types="vite/client" />
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import { installFakeGateKey } from "./gatekeyFake";
import { day, financeSetup } from "./financeFake";

const modules = import.meta.glob("../../convex/**/*.ts");
beforeEach(() => installFakeGateKey());
beforeAll(() => {
  process.env.CONVEX_SITE_URL = "https://example.convex.site";
  process.env.MCP_CONSENT_URL = "https://example.com/mcp/consent";
});
afterAll(() => {
  delete process.env.CONVEX_SITE_URL;
  delete process.env.MCP_CONSENT_URL;
});

const base = {
  type: "expense", name: "Compra", amountCents: 10000, date: day(2026, 3, 10), status: "pending",
  isCredit: false, isRecurring: false, includeInStats: true,
};
const period = (tx) => [tx.competenceYear, tx.competenceMonth];

describe("lançar", () => {
  test("à vista às 23h do último dia fica no mês de São Paulo e guarda o vencimento", async () => {
    const s = await financeSetup(modules);
    await s.asUser.mutation(api.transactions.addTransaction, {
      ...base, date: Date.UTC(2026, 3, 1, 2), dueDate: day(2026, 4, 7),
    });
    const [tx] = await s.all();
    expect(period(tx)).toEqual([2026, 3]);
    expect(tx.dueDate).toBe(day(2026, 4, 7));
  });

  test("no cartão o vencimento é o da fatura", async () => {
    const s = await financeSetup(modules);
    const add = (date) =>
      s.asUser.mutation(api.transactions.addTransaction, { ...base, date, isCredit: true, creditCardId: s.cardId });
    await add(day(2026, 3, 19));
    await add(day(2026, 3, 20));
    const [before, after] = await s.all();
    expect(period(before)).toEqual([2026, 3]);
    expect(before.dueDate).toBe(day(2026, 4, 5));
    expect(period(after)).toEqual([2026, 4]);
    expect(after.dueDate).toBe(day(2026, 5, 5));
  });

  test("cartão que fecha no dia 31 fecha no último dia de fevereiro", async () => {
    const s = await financeSetup(modules);
    await s.t.run((c) => c.db.patch(s.cardId, { closingDay: 31 }));
    await s.asUser.mutation(api.transactions.addTransaction, {
      ...base, date: day(2026, 2, 28), isCredit: true, creditCardId: s.cardId,
    });
    expect(period((await s.all())[0])).toEqual([2026, 3]);
  });

  test("cada parcela vence na sua fatura", async () => {
    const s = await financeSetup(modules);
    await s.asUser.mutation(api.transactions.addTransaction, {
      ...base, date: day(2026, 11, 25), installments: 3, isCredit: true, creditCardId: s.cardId,
    });
    const txs = await s.all();
    expect(txs.map(period)).toEqual([[2026, 12], [2027, 1], [2027, 2]]);
    expect(txs.map((x) => x.dueDate)).toEqual([day(2027, 1, 5), day(2027, 2, 5), day(2027, 3, 5)]);
    expect(txs.reduce((sum, x) => sum + x.amountCents, 0)).toBe(10000);
  });

  test("parcelas sem cartão vencem no mesmo dia de cada mês", async () => {
    const s = await financeSetup(modules);
    await s.asUser.mutation(api.transactions.addTransaction, {
      ...base, date: day(2026, 1, 10), dueDate: day(2026, 1, 31), installments: 3,
    });
    expect((await s.all()).map((x) => x.dueDate)).toEqual([day(2026, 1, 31), day(2026, 2, 28), day(2026, 3, 31)]);
  });

  test("cartão marcado sem escolher qual é erro claro", async () => {
    const s = await financeSetup(modules);
    await expect(
      s.asUser.mutation(api.transactions.addTransaction, { ...base, isCredit: true }),
    ).rejects.toThrow(/Escolha o cartão/);
    expect(await s.all()).toHaveLength(0);
  });
});

describe("editar", () => {
  const edit = (s, args) => s.asUser.mutation(api.transactions.editTransaction, args);

  test("mudar a data recalcula o mês e a fatura", async () => {
    const s = await financeSetup(modules);
    const id = await s.insertTx({ isCredit: true, creditCardId: s.cardId, dueDate: day(2026, 4, 5) });
    await edit(s, { id, date: day(2026, 3, 25) });
    const tx = await s.get(id);
    expect(tx.date).toBe(day(2026, 3, 25));
    expect(period(tx)).toEqual([2026, 4]);
    expect(tx.dueDate).toBe(day(2026, 5, 5));
  });

  test("pago que vai para o cartão continua pago", async () => {
    const s = await financeSetup(modules);
    const id = await s.insertTx({ status: "paid", date: day(2026, 3, 22) });
    await edit(s, { id, creditCardId: s.cardId });
    expect(await s.get(id)).toMatchObject({
      status: "paid", isCredit: true, creditCardId: s.cardId, competenceMonth: 4, dueDate: day(2026, 5, 5),
    });
  });

  test("tirar o cartão volta ao mês da compra e limpa o vencimento da fatura", async () => {
    const s = await financeSetup(modules);
    const id = await s.insertTx({
      isCredit: true, creditCardId: s.cardId, date: day(2026, 3, 22), competenceMonth: 4, dueDate: day(2026, 5, 5),
    });
    await edit(s, { id, creditCardId: null });
    const tx = await s.get(id);
    expect(tx.isCredit).toBe(false);
    expect(tx.creditCardId).toBeUndefined();
    expect(tx.dueDate).toBeUndefined();
    expect(period(tx)).toEqual([2026, 3]);
  });

  test("mesma data e mesmo cartão não mexem no mês escolhido à mão", async () => {
    const s = await financeSetup(modules);
    const id = await s.insertTx({ competenceMonth: 1 });
    await edit(s, { id, name: "Conta de luz", date: day(2026, 3, 10), creditCardId: null });
    expect(await s.get(id)).toMatchObject({ name: "Conta de luz", competenceMonth: 1 });
  });

  test("vencimento: grava, limpa e é recusado no cartão", async () => {
    const s = await financeSetup(modules);
    const id = await s.insertTx();
    await edit(s, { id, dueDate: day(2026, 3, 15) });
    expect((await s.get(id)).dueDate).toBe(day(2026, 3, 15));
    await edit(s, { id, dueDate: null });
    expect((await s.get(id)).dueDate).toBeUndefined();
    await expect(edit(s, { id, creditCardId: s.cardId, dueDate: day(2026, 3, 15) })).rejects.toThrow(/fatura/);
  });

  test("limpa categoria e descrição", async () => {
    const s = await financeSetup(modules);
    const id = await s.insertTx({ categoryId: s.categoryId, description: "x" });
    await edit(s, { id, categoryId: null, description: "" });
    const tx = await s.get(id);
    expect(tx.categoryId).toBeUndefined();
    expect(tx.description).toBeUndefined();
  });

  test("cartão de outra pessoa é recusado", async () => {
    const s = await financeSetup(modules);
    const other = await s.t.run(async (c) => {
      const userId = await c.db.insert("users", { email: "b@test.dev" });
      return await c.db.insert("creditCards", {
        userId, name: "Outro", closingDay: 1, paymentDay: 5, isEnabled: true, createdAt: 1,
      });
    });
    const id = await s.insertTx();
    await expect(edit(s, { id, creditCardId: other })).rejects.toThrow(/Cartão não encontrado/);
  });

  test("parcela não troca data nem cartão", async () => {
    const s = await financeSetup(modules);
    const id = await s.insertTx({ installmentGroupId: "g", installmentNumber: 1, totalInstallments: 2 });
    await expect(edit(s, { id, date: day(2026, 5, 1) })).rejects.toThrow(/parcela|recorr/);
    await expect(edit(s, { id, creditCardId: s.cardId })).rejects.toThrow(/parcela|recorr/);
    await edit(s, { id, amountCents: 2000 });
    expect((await s.get(id)).amountCents).toBe(2000);
  });

  describe("ocorrência de recorrência", () => {
    async function withRule(s) {
      const ruleId = await s.t.run((c) =>
        c.db.insert("recurringRules", {
          userId: s.userId, type: "expense", name: "Conta", amountCents: 1000, isSubscription: false,
          includeInStats: true, dueDay: 10, startMonth: 3, startYear: 2026, status: "active", createdAt: 1, updatedAt: 1,
        }),
      );
      const extra = { isRecurring: true, recurringRuleId: ruleId, recurringGroupId: "r" };
      return [await s.insertTx(extra), await s.insertTx({ ...extra, competenceMonth: 4 })];
    }

    test("mudar um mês marca a exceção e não vaza para os outros", async () => {
      const s = await financeSetup(modules);
      const [first, second] = await withRule(s);
      const contactId = await s.t.run((c) =>
        c.db.insert("contacts", { userId: s.userId, name: "Maria", isActive: true, createdAt: 1 }),
      );
      await edit(s, { id: first, amountCents: 1500, contactId });
      expect(await s.get(first)).toMatchObject({ amountCents: 1500, isRuleOverride: true, contactId });
      const other = await s.get(second);
      expect(other.isRuleOverride).toBeUndefined();
      expect(other.contactId).toBeUndefined();
    });

    test("só marcar como pago, ou salvar sem mudar nada, não marca", async () => {
      const s = await financeSetup(modules);
      const [first] = await withRule(s);
      await edit(s, { id: first, status: "paid", name: "Conta", amountCents: 1000, contactId: null });
      const tx = await s.get(first);
      expect(tx.status).toBe("paid");
      expect(tx.isRuleOverride).toBeUndefined();
    });
  });
});

describe("totais do mês", () => {
  test("saldo é o recebido menos o pago; previsto conta tudo", async () => {
    const s = await financeSetup(modules);
    await s.insertTx({ type: "income", status: "paid", amountCents: 5000 });
    await s.insertTx({ type: "income", status: "pending", amountCents: 3000 });
    await s.insertTx({ status: "paid", amountCents: 1000 });
    await s.insertTx({ status: "pending", amountCents: 500 });
    await s.insertTx({ status: "paid", amountCents: 9999, includeInStats: false });
    expect(await s.asUser.query(api.transactions.summarize, { month: 3, year: 2026 })).toEqual({
      totalIncome: 8000, totalExpense: 1500, received: 5000, paid: 1000, toReceive: 3000, pending: 500,
      balance: 4000, forecast: 6500,
    });
    const r = await s.mcp("get_month_summary", { month: "2026-03" });
    expect(r.structured).toEqual({
      month: "2026-03", income: 80, expense: 15, received: 50, paid: 10, toReceive: 30, pending: 5,
      balance: 40, forecast: 65,
    });
  });
});

describe("edit_transaction no MCP", () => {
  test("troca data, cartão e vencimento", async () => {
    const s = await financeSetup(modules);
    const id = await s.insertTx({ categoryId: s.categoryId });
    const onCard = await s.mcp("edit_transaction", { transaction: id, date: "2026-03-25", card: "nubank" });
    expect(onCard.data.after).toMatchObject({
      date: "2026-03-25", card: "Nubank", month: "2026-04", dueDate: "2026-05-05", category: "Mercado", name: "Conta",
    });
    const cash = await s.mcp("edit_transaction", { transaction: id, card: "nenhum", dueDate: "2026-03-30" });
    expect(cash.data.after).toMatchObject({ month: "2026-03", dueDate: "2026-03-30" });
    expect(cash.data.after.card).toBeUndefined();
    const cleared = await s.mcp("edit_transaction", { transaction: id, dueDate: "nenhum" });
    expect(cleared.data.after.dueDate).toBeUndefined();
  });

  test("add_transaction aceita vencimento", async () => {
    const s = await financeSetup(modules);
    const r = await s.mcp("add_transaction", {
      type: "despesa", name: "Luz", amount: 90, date: "2026-03-02", dueDate: "2026-03-12", paid: false,
    });
    expect(r.data.first.dueDate).toBe("2026-03-12");
  });
});
