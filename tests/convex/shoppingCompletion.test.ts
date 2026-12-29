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

async function setup() {
  const s = await financeSetup(modules);
  const listId = await s.asUser.mutation(api.shoppingLists.create, { name: "Feira", month: 2, year: 2026, budgetCents: 0 });
  for (const [name, unitPriceCents] of [["Arroz", 1000], ["Leite", 500]])
    await s.asUser.mutation(api.shoppingItems.addItem, { listId, name, unit: "un", quantity: 1, unitPriceCents });
  const items = await s.all("shoppingItems");
  const toggle = (item) => s.asUser.mutation(api.shoppingItems.togglePurchased, { itemId: item._id });
  const complete = (args = {}) => s.asUser.mutation(api.shoppingLists.complete, { id: listId, ...args });
  return { ...s, listId, items, toggle, complete };
}

describe("concluir lista", () => {
  test("à vista: paga, no mês da lista, com categoria e data", async () => {
    const s = await setup();
    const id = await s.complete({ completedAt: day(2026, 3, 25), categoryId: s.categoryId });
    expect(await s.get(id)).toMatchObject({
      name: "Feira", amountCents: 1500, status: "paid", categoryId: s.categoryId, date: day(2026, 3, 25),
      competenceMonth: 2, competenceYear: 2026,
    });
    expect((await s.get(s.listId)).transactionId).toBe(id);
  });

  test("no cartão: pendente, na fatura da data da compra", async () => {
    const s = await setup();
    const id = await s.complete({ completedAt: day(2026, 3, 25), creditCardId: s.cardId });
    expect(await s.get(id)).toMatchObject({
      status: "pending", isCredit: true, creditCardId: s.cardId, competenceMonth: 4, dueDate: day(2026, 5, 5),
    });
  });

  test("marcar o último item conclui; desmarcar reabre e apaga a despesa", async () => {
    const s = await setup();
    await s.toggle(s.items[0]);
    expect(await s.all()).toHaveLength(0);
    await s.toggle(s.items[1]);
    expect(await s.all()).toHaveLength(1);
    expect((await s.get(s.listId)).status).toBe("completed");
    await s.toggle(s.items[1]);
    expect(await s.all()).toHaveLength(0);
    expect((await s.get(s.listId)).status).toBe("active");
  });

  test("marcar itens depois de concluir não reabre nem duplica a despesa", async () => {
    const s = await setup();
    const id = await s.complete();
    await s.toggle(s.items[0]);
    await s.toggle(s.items[1]);
    expect((await s.all()).map((x) => x._id)).toEqual([id]);
    expect((await s.get(s.listId)).status).toBe("completed");
  });

  test("editar, apagar ou acrescentar item atualiza a despesa", async () => {
    const s = await setup();
    const id = await s.complete();
    const amount = async () => (await s.get(id)).amountCents;
    await s.asUser.mutation(api.shoppingItems.updateItem, { id: s.items[0]._id, unitPriceCents: 2000 });
    expect(await amount()).toBe(2500);
    await s.asUser.mutation(api.shoppingItems.deleteItem, { id: s.items[1]._id });
    expect(await amount()).toBe(2000);
    await s.asUser.mutation(api.shoppingItems.addItem, {
      listId: s.listId, name: "Pão", unit: "un", quantity: 1, unitPriceCents: 300,
    });
    expect(await amount()).toBe(2300);
  });

  test("despesa apagada à mão não impede editar item nem reabrir", async () => {
    const s = await setup();
    const id = await s.complete();
    await s.asUser.mutation(api.transactions.deleteTransaction, { id, mode: "single" });
    await s.asUser.mutation(api.shoppingItems.updateItem, { id: s.items[0]._id, unitPriceCents: 2000 });
    await s.asUser.mutation(api.shoppingLists.reopen, { id: s.listId });
    expect((await s.get(s.listId)).status).toBe("active");
  });

  test("MCP: categoria, cartão e data", async () => {
    const s = await setup();
    const r = await s.mcp("complete_shopping_list", { list: "Feira", date: "2026-03-25", category: "mercado", card: "nubank" });
    expect(r.data).toMatchObject({
      list: "Feira", alreadyCompleted: false, expenseAmount: 15,
      expense: { category: "Mercado", card: "Nubank", month: "2026-04", status: "pendente" },
    });
    const edited = await s.mcp("edit_shopping_item", { list: "Feira", item: "Arroz", price: 20 });
    expect(edited.data.note).toContain("atualizada");
  });
});
