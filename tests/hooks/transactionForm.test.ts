// @ts-nocheck
import { describe, expect, test } from "vitest";
import { addPayload, canSubmit, editPayload, emptyForm, formFromTransaction } from "../../src/lib/transactionForm";

const day = (y, m, d) => Date.UTC(y, m - 1, d, 15);
const tx = (extra = {}) => ({
  _id: "x", type: "expense", name: "Luz", amountCents: 1050, date: day(2026, 3, 10), status: "pending",
  isCredit: false, isRecurring: false, includeInStats: true, ...extra,
});

describe("formulário de lançamento", () => {
  test("às 21h30 de São Paulo a data padrão ainda é hoje", () => {
    expect(emptyForm(Date.UTC(2026, 2, 11, 0, 30)).date).toBe("2026-03-10");
  });

  test("editar carrega tipo, data, cartão e vencimento do lançamento", () => {
    expect(formFromTransaction(tx({ type: "income", dueDate: day(2026, 3, 15) }))).toMatchObject({
      type: "income", amount: "10.5", date: "2026-03-10", dueDate: "2026-03-15", isCredit: false,
    });
    expect(formFromTransaction(tx({ isCredit: true, creditCardId: "c" }))).toMatchObject({
      isCredit: true, creditCardId: "c",
    });
  });

  test("à vista grava data e vencimento, e tira o cartão", () => {
    const form = { ...formFromTransaction(tx()), date: "2026-03-12", dueDate: "2026-03-20" };
    expect(editPayload(form, tx())).toMatchObject({
      id: "x", date: day(2026, 3, 12), dueDate: day(2026, 3, 20), creditCardId: null,
    });
    expect(editPayload({ ...form, dueDate: "" }, tx()).dueDate).toBeNull();
  });

  test("no cartão não envia vencimento", () => {
    const form = { ...formFromTransaction(tx()), isCredit: true, creditCardId: "c", dueDate: "2026-03-20" };
    expect(editPayload(form, tx())).toMatchObject({ creditCardId: "c" });
    expect(editPayload(form, tx())).not.toHaveProperty("dueDate");
    expect(addPayload(form).dueDate).toBeUndefined();
  });

  test("parcela ou recorrência não envia data nem cartão", () => {
    for (const group of [{ installmentGroupId: "g" }, { recurringGroupId: "g" }, { recurringRuleId: "r" }]) {
      const target = tx({ ...group, isCredit: true, creditCardId: "c" });
      const payload = editPayload(formFromTransaction(target), target);
      expect(payload).not.toHaveProperty("date");
      expect(payload).not.toHaveProperty("creditCardId");
      expect(payload).not.toHaveProperty("dueDate");
    }
  });

  test("só deixa salvar com nome, valor, data e cartão escolhido", () => {
    const form = { ...emptyForm(), name: "Luz", amount: "10" };
    expect(canSubmit(form)).toBe(true);
    expect(canSubmit({ ...form, date: "" })).toBe(false);
    expect(canSubmit({ ...form, isCredit: true })).toBe(false);
    expect(canSubmit({ ...form, isCredit: true, creditCardId: "c" })).toBe(true);
  });
});
