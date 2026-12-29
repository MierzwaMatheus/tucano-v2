// @ts-nocheck
/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import * as useCases from "../../convex/telegramUseCases";
import { installFakeGateKey } from "./gatekeyFake";
import { day, financeSetup } from "./financeFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const NIGHT_OF_MARCH_31 = Date.UTC(2026, 3, 1, 1, 30);

beforeEach(() => {
  installFakeGateKey();
  vi.useFakeTimers({ toFake: ["Date"], now: day(2026, 3, 10) });
});
afterEach(() => vi.useRealTimers());

const purchase = { type: "expense", amountCents: 9000, name: "Tênis" };
const period = (tx) => [tx.competenceYear, tx.competenceMonth];

describe("lançamentos pelo bot", () => {
  test("compra no cartão nasce pendente e respeita o fechamento", async () => {
    const s = await financeSetup(modules);
    vi.setSystemTime(day(2026, 3, 25));
    await s.bot((c) =>
      useCases.executeTransactionAddCredit(c, s.userId, { ...purchase, cardName: "nubank", isPaid: true }),
    );
    const [tx] = await s.all();
    expect(tx).toMatchObject({ status: "pending", isCredit: true, creditCardId: s.cardId, dueDate: day(2026, 5, 5) });
    expect(period(tx)).toEqual([2026, 4]);
  });

  test("mês pedido pela pessoa vale mais que o fechamento, mesmo sem o ano", async () => {
    const s = await financeSetup(modules);
    await s.bot((c) =>
      useCases.executeTransactionAddCredit(c, s.userId, {
        ...purchase, cardName: "Nubank", installments: 2, competenceMonth: 2,
      }),
    );
    const txs = await s.all();
    expect(txs.map(period)).toEqual([[2026, 2], [2026, 3]]);
    expect(txs[0].dueDate).toBe(day(2026, 3, 5));
  });

  test("à vista aceita o mês pedido", async () => {
    const s = await financeSetup(modules);
    await s.bot((c) => useCases.executeTransactionAdd(c, s.userId, { ...purchase, competenceMonth: 2 }));
    expect(period((await s.all())[0])).toEqual([2026, 2]);
  });

  test("recorrente que não é assinatura cria a série", async () => {
    const s = await financeSetup(modules);
    await s.bot((c) =>
      useCases.executeTransactionAddRecurring(c, s.userId, { ...purchase, name: "Aluguel", isSubscription: false }),
    );
    const txs = await s.all();
    expect(txs.length).toBeGreaterThan(1);
    expect(txs.every((x) => x.isRecurring && x.status === "pending")).toBe(true);
  });

  test("recorrente no cartão usa o cartão; cartão desconhecido não lança", async () => {
    const s = await financeSetup(modules);
    const add = (cardName) =>
      s.bot((c) =>
        useCases.executeTransactionAddRecurring(c, s.userId, { ...purchase, isSubscription: true, cardName }),
      );
    expect(await add("Inter")).toContain("não encontrado");
    expect(await s.all()).toHaveLength(0);
    await add("Nubank");
    expect((await s.all()).every((x) => x.isCredit && x.creditCardId === s.cardId)).toBe(true);
  });
});

describe("consultas do bot", () => {
  test("no fim da noite do dia 31 o mês ainda é o de São Paulo", async () => {
    const s = await financeSetup(modules);
    vi.setSystemTime(NIGHT_OF_MARCH_31);
    await s.insertTx({ type: "income", status: "paid", amountCents: 5000 });
    await s.insertTx({ status: "pending", amountCents: 2000 });
    const summary = await s.bot((c) => useCases.executeQueryMonthSummary(c, s.userId));
    expect(summary).toContain("Saldo (recebido menos pago): R$ 50.00");
    expect(summary).toContain("Previsto: R$ 30.00");
    await s.bot((c) => useCases.executeShoppingListCreate(c, s.userId, { name: "Feira" }));
    expect((await s.all("shoppingLists"))[0].month).toBe(3);
  });

  test("sem mês mostra o atual, e o filtro de tipo não perde lançamentos", async () => {
    const s = await financeSetup(modules);
    for (let i = 0; i < 25; i++) await s.insertTx();
    await s.insertTx({ type: "income", name: "Salário" });
    await s.insertTx({ type: "income", name: "Outro mês", competenceMonth: 4 });
    const out = await s.bot((c) => useCases.executeQueryTransactions(c, s.userId, { type: "income" }));
    expect(out).toContain("Salário");
    expect(out).not.toContain("Outro mês");
  });
});
