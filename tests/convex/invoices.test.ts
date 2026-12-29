// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import {
  getInvoiceForUser,
  listPayableInvoicesForUser,
  partialPaidInMonthForUser,
  payInvoiceWithAmountForUser,
  summarizeCardsForUser,
  undoInvoicePaymentForUser,
} from "../../convex/invoices";
import { asGateKeyUser, installFakeGateKey } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const NOW = Date.UTC(2026, 11, 15, 15);
const DEC = { month: 12, year: 2026 };

beforeEach(() => installFakeGateKey());

async function setup(cardExtra = {}) {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "a@a.com" }));
  const other = await t.run((c) => c.db.insert("users", { email: "b@b.com" }));
  const cardId = await t.run((c) =>
    c.db.insert("creditCards", {
      userId, name: "Nubank", closingDay: 10, paymentDay: 20, isEnabled: true, createdAt: 1, ...cardExtra,
    }),
  );
  const tx = (month, year, amountCents, extra = {}) =>
    t.run((c) =>
      c.db.insert("transactions", {
        userId, type: "expense", name: "Compra", amountCents, date: NOW, status: "pending",
        isCredit: true, creditCardId: cardId, isRecurring: false, includeInStats: true,
        competenceMonth: month, competenceYear: year, createdAt: 1, ...extra,
      }),
    );
  const pay = (args = {}, now = NOW, who = userId) =>
    t.run((c) => payInvoiceWithAmountForUser(c, who, { cardId, ...DEC, ...args }, now));
  const undo = (paymentId, who = userId) =>
    t.run((c) => undoInvoicePaymentForUser(c, who, { paymentId }));
  const detail = (period = DEC, now = NOW, who = userId) =>
    t.run((c) => getInvoiceForUser(c, who, { cardId, ...period }, now));
  const summary = async (now = NOW) =>
    (await t.run((c) => summarizeCardsForUser(c, userId, now)))[0];
  const status = async (id) => (await t.run((c) => c.db.get(id))).status;
  return { t, userId, other, cardId, tx, pay, undo, detail, summary, status };
}

describe("situação e datas", () => {
  test("fecha no dia do fechamento, no fuso de São Paulo", async () => {
    const { tx, detail } = await setup();
    await tx(12, 2026, 10000);
    expect((await detail(DEC, Date.UTC(2026, 11, 10, 2, 59))).status).toBe("open");
    expect((await detail(DEC, Date.UTC(2026, 11, 10, 3, 0))).status).toBe("closed");
  });

  test("vencimento cai no mês seguinte quando o dia é antes do fechamento", async () => {
    const { detail } = await setup({ closingDay: 25, paymentDay: 5 });
    const d = await detail();
    expect(d.closingDate).toBe(Date.UTC(2026, 11, 25, 15));
    expect(d.dueDate).toBe(Date.UTC(2027, 0, 5, 15));
  });

  test("o vencimento gravado nos lançamentos vale mais que o do cartão alterado depois", async () => {
    const { tx, detail } = await setup();
    const due = Date.UTC(2026, 11, 18, 15);
    await tx(12, 2026, 100, { dueDate: due });
    expect((await detail()).dueDate).toBe(due);
  });

  test("fica vencida só depois do dia do vencimento", async () => {
    const { tx, detail } = await setup();
    await tx(12, 2026, 100);
    expect((await detail(DEC, Date.UTC(2026, 11, 20, 20))).isOverdue).toBe(false);
    expect((await detail(DEC, Date.UTC(2026, 11, 21, 15))).isOverdue).toBe(true);
  });

  test("fatura antiga com tudo pago e sem registro aparece paga", async () => {
    const { tx, detail } = await setup();
    await tx(3, 2026, 5000, { status: "paid" });
    expect(await detail({ month: 3, year: 2026 })).toMatchObject({
      status: "paid", totalCents: 5000, paidCents: 5000, remainingCents: 0, payments: [],
    });
  });

  test("receita no cartão abate do total", async () => {
    const { tx, detail } = await setup();
    await tx(12, 2026, 10000);
    await tx(12, 2026, 3000, { type: "income" });
    expect(await detail()).toMatchObject({ totalCents: 7000, remainingCents: 7000 });
  });
});

describe("pagar", () => {
  test("sem valor paga o que falta, quita os pendentes e guarda quais foram", async () => {
    const { t, tx, pay, detail, status } = await setup();
    const a = await tx(12, 2026, 10000);
    const refund = await tx(12, 2026, 3000, { type: "income" });
    const before = await tx(12, 2026, 500, { status: "paid" });
    const r = await pay();
    expect(r).toMatchObject({ amountCents: 7000, settled: true, count: 2, remainingCents: 0 });
    const doc = await t.run((c) => c.db.get(r.paymentId));
    expect(doc.settledIds.sort()).toEqual([a, refund].sort());
    expect(doc.settledIds).not.toContain(before);
    expect(await status(a)).toBe("paid");
    expect(await detail()).toMatchObject({ status: "paid", totalCents: 7500, paidCents: 7500 });
  });

  test("não cobriu: fica parcial e nada é quitado; completar quita", async () => {
    const { tx, pay, detail, status } = await setup();
    const a = await tx(12, 2026, 10000);
    expect(await pay({ amountCents: 4000 })).toMatchObject({ settled: false, count: 0, remainingCents: 6000 });
    expect(await status(a)).toBe("pending");
    expect(await detail()).toMatchObject({ status: "partial", paidCents: 4000, remainingCents: 6000 });
    expect(await pay({ amountCents: 6000 })).toMatchObject({ settled: true });
    expect(await status(a)).toBe("paid");
    expect(await detail()).toMatchObject({ status: "paid", paidCents: 10000, remainingCents: 0 });
  });

  test("guarda a data informada e recusa data futura", async () => {
    const { t, tx, pay } = await setup();
    await tx(12, 2026, 10000);
    const paidAt = Date.UTC(2026, 11, 12, 15);
    const { paymentId } = await pay({ amountCents: 100, paidAt });
    expect((await t.run((c) => c.db.get(paymentId))).paidAt).toBe(paidAt);
    await expect(pay({ paidAt: Date.UTC(2026, 11, 16, 15) })).rejects.toThrow(/futura/);
  });

  test.each([0, -1, 10001, 10.5, NaN])("recusa o valor %s", async (amountCents) => {
    const { t, tx, pay } = await setup();
    await tx(12, 2026, 10000);
    await expect(pay({ amountCents })).rejects.toThrow();
    expect(await t.run((c) => c.db.query("invoicePayments").collect())).toHaveLength(0);
  });

  test("recusa pagar fatura sem nada em aberto", async () => {
    const { pay } = await setup();
    await expect(pay()).rejects.toThrow(/nada a pagar/);
  });

  test("compra depois da fatura paga reabre só a diferença", async () => {
    const { tx, pay, detail } = await setup();
    await tx(12, 2026, 10000);
    await pay({ amountCents: 3000 });
    await pay();
    await tx(12, 2026, 2000);
    expect(await detail()).toMatchObject({ status: "partial", totalCents: 12000, paidCents: 10000, remainingCents: 2000 });
    expect(await pay()).toMatchObject({ amountCents: 2000, settled: true });
  });

  test("apagar um lançamento já quitado não esconde uma compra nova", async () => {
    const { t, tx, pay, detail } = await setup();
    const a = await tx(12, 2026, 10000);
    await pay();
    await t.run((c) => c.db.delete(a));
    await tx(12, 2026, 2000);
    expect((await detail()).remainingCents).toBe(2000);
  });
});

describe("desfazer", () => {
  test("devolve só o que o pagamento quitou e ainda está pago", async () => {
    const { t, tx, pay, undo, detail, status } = await setup();
    const before = await tx(12, 2026, 500, { status: "paid" });
    const a = await tx(12, 2026, 10000);
    const gone = await tx(12, 2026, 100);
    const { paymentId } = await pay();
    await t.run((c) => c.db.delete(gone));
    expect(await undo(paymentId)).toMatchObject({ restored: 1 });
    expect(await status(a)).toBe("pending");
    expect(await status(before)).toBe("paid");
    expect(await detail()).toMatchObject({ status: "closed", remainingCents: 10000, payments: [] });
  });

  test("desfazer o que quitou faz o parcial anterior voltar a contar", async () => {
    const { tx, pay, undo, detail } = await setup();
    await tx(12, 2026, 10000);
    await pay({ amountCents: 3000 });
    const { paymentId } = await pay();
    await undo(paymentId);
    expect(await detail()).toMatchObject({ status: "partial", paidCents: 3000, remainingCents: 7000 });
  });

  test("pagamento anterior a uma quitação só sai depois dela", async () => {
    const { tx, pay, undo, detail } = await setup();
    await tx(12, 2026, 10000);
    const first = await pay({ amountCents: 3000 });
    const second = await pay();
    expect((await detail()).payments.map((p) => p.canUndo)).toEqual([false, true]);
    await expect(undo(first.paymentId)).rejects.toThrow(/mais recente/);
    await undo(second.paymentId);
    await undo(first.paymentId);
    expect((await detail()).remainingCents).toBe(10000);
  });
});

describe("limite", () => {
  test("conta pendentes de qualquer mês, parcelas futuras e desconta o parcial", async () => {
    const { tx, pay, summary } = await setup({ creditLimitCents: 100000 });
    await tx(6, 2026, 1000);
    await tx(12, 2026, 10000);
    await tx(12, 2026, 700, { status: "paid" });
    await tx(12, 2026, 500, { type: "income" });
    await tx(8, 2027, 2000, { installmentGroupId: "p", installmentNumber: 9, totalInstallments: 10 });
    await pay({ amountCents: 4000 });
    expect(await summary()).toMatchObject({ usedLimitCents: 8500, availableLimitCents: 91500 });
    await pay();
    expect(await summary()).toMatchObject({ usedLimitCents: 3000 });
  });

  test("recorrência só ocupa até a próxima fatura", async () => {
    const { tx, summary } = await setup();
    const rec = { isRecurring: true, recurringGroupId: "r" };
    await tx(1, 2027, 100, rec);
    await tx(2, 2027, 100, rec);
    await tx(3, 2027, 100, rec);
    const s = await summary();
    expect(s.current).toMatchObject({ month: 1, year: 2027 });
    expect(s.next).toMatchObject({ month: 2, year: 2027 });
    expect(s.usedLimitCents).toBe(200);
    expect(s.availableLimitCents).toBeNull();
  });
});

describe("faturas a pagar e resumo", () => {
  test("lista os meses esquecidos, do mais antigo ao atual, sem os futuros", async () => {
    const { t, userId, cardId, tx } = await setup();
    await tx(6, 2026, 1000);
    await tx(12, 2026, 2000);
    await tx(1, 2027, 3000);
    await tx(5, 2027, 4000);
    await tx(8, 2026, 9000, { status: "paid" });
    const list = await t.run((c) => listPayableInvoicesForUser(c, userId, { cardId }, NOW));
    expect(list.map((i) => [i.month, i.remainingCents])).toEqual([[6, 1000], [12, 2000], [1, 3000]]);
  });

  test("a fatura que importa é a fechada mais antiga em aberto; sem nenhuma, a atual", async () => {
    const { tx, pay, summary } = await setup();
    await tx(12, 2026, 2000);
    expect((await summary()).focus).toMatchObject(DEC);
    await pay();
    expect((await summary()).focus).toMatchObject({ month: 1, year: 2027 });
  });
});

describe("dono", () => {
  test("outra pessoa não vê, não paga e não desfaz", async () => {
    const { t, other, cardId, tx, pay, undo, detail } = await setup();
    await tx(12, 2026, 10000);
    const { paymentId } = await pay({ amountCents: 100 });
    await expect(detail(DEC, NOW, other)).rejects.toThrow(/não encontrado/);
    await expect(pay({}, NOW, other)).rejects.toThrow(/não encontrado/);
    await expect(undo(paymentId, other)).rejects.toThrow(/não encontrado/);
    await expect(t.run((c) => listPayableInvoicesForUser(c, other, { cardId }, NOW))).rejects.toThrow(/não encontrado/);
    expect(await t.run((c) => summarizeCardsForUser(c, other, NOW))).toEqual([]);
  });
});

describe("parcial do mês", () => {
  test("soma só o que ainda não foi quitado, sem passar do pendente", async () => {
    const { t, userId, tx, pay } = await setup();
    const a = await tx(12, 2026, 10000);
    await pay({ amountCents: 4000 });
    const partial = () => t.run((c) => partialPaidInMonthForUser(c, userId, DEC));
    expect(await partial()).toBe(4000);
    await t.run((c) => c.db.patch(a, { amountCents: 3000 }));
    expect(await partial()).toBe(3000);
    await t.run((c) => c.db.patch(a, { amountCents: 10000 }));
    await pay();
    expect(await partial()).toBe(0);
  });
});

describe("cartão", () => {
  test("remover avisa quanto falta, some dos formulários e a fatura segue pagável; reativar volta", async () => {
    const { t, userId, cardId, tx, pay, summary } = await setup();
    const asUser = await asGateKeyUser(t, userId);
    await tx(12, 2026, 10000);
    expect(await asUser.mutation(api.creditCards.disable, { id: cardId })).toEqual({ owedCents: 10000 });
    expect(await asUser.query(api.creditCards.list, {})).toHaveLength(0);
    expect(await summary()).toMatchObject({ isEnabled: false, owedCents: 10000 });
    await pay();
    expect((await summary()).owedCents).toBe(0);
    await asUser.mutation(api.creditCards.enable, { id: cardId });
    expect(await asUser.query(api.creditCards.list, {})).toHaveLength(1);
  });

  test("editar valida os dias, não apaga o que não veio e permite tirar o limite", async () => {
    const { t, userId, cardId, tx } = await setup({ creditLimitCents: 5000 });
    const asUser = await asGateKeyUser(t, userId);
    const a = await tx(12, 2026, 100);
    for (const day of [0, 32, 1.5]) {
      await expect(asUser.mutation(api.creditCards.update, { id: cardId, closingDay: day })).rejects.toThrow(/1 a 31/);
      await expect(asUser.mutation(api.creditCards.create, { name: "X", closingDay: 1, paymentDay: day })).rejects.toThrow(/1 a 31/);
    }
    await expect(asUser.mutation(api.creditCards.update, { id: cardId, name: "  " })).rejects.toThrow(/nome/);
    await asUser.mutation(api.creditCards.update, { id: cardId, closingDay: 5, name: undefined });
    expect(await t.run((c) => c.db.get(cardId))).toMatchObject({ name: "Nubank", closingDay: 5, creditLimitCents: 5000 });
    expect(await t.run((c) => c.db.get(a))).toMatchObject({ competenceMonth: 12, competenceYear: 2026 });
    await asUser.mutation(api.creditCards.update, { id: cardId, creditLimitCents: null });
    expect((await t.run((c) => c.db.get(cardId))).creditLimitCents).toBeUndefined();
  });
});
