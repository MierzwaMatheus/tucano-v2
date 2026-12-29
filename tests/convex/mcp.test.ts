// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import mcpTest from "@convex-dev/mcp/test";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ALL, asGateKeyUser, gatekey, installFakeGateKey } from "./gatekeyFake";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { mcp } from "../../convex/mcp";
import { parseDate, parsePeriod, todayIso } from "../../convex/lib/mcpHelpers";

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

function setup() {
  const t = convexTest(schema, modules);
  mcpTest.register(t);
  return t;
}

async function newUser(t, scopes?: string[], gkPermissions: string[] = ALL) {
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", { email: `${Math.random()}@test.dev` }),
  );
  const asUser = await asGateKeyUser(t, userId, gkPermissions);
  const sub = asUser.sub;
  const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, {
    userId,
    name: "test",
    scopes,
  });
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = await t.fetch("/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    });
    const body = await res.json();
    const text = body.result?.content?.[0]?.text;
    let data;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    return { status: res.status, body, text, data, isError: !!body.result?.isError };
  };
  return { userId, sub, asUser, call };
}

describe("MCP do Tucano", () => {
  test("o agente só age com a permissão que a pessoa tem hoje no GateKey", async () => {
    const t = setup();
    const leitor = await newUser(t, undefined, ["tucano:read"]);
    expect((await leitor.call("list_categories")).isError).toBe(false);
    const criar = await leitor.call("add_transaction", {
      name: "Mercado",
      amount: 10,
      type: "despesa",
    });
    expect(criar.isError).toBe(true);
    expect(criar.text).toMatch(/permissão/);
    expect(await t.run((ctx) => ctx.db.query("transactions").collect())).toHaveLength(0);
  });

  test("acesso suspenso ou retirado no GateKey corta o agente na hora", async () => {
    const t = setup();
    const a = await newUser(t);
    expect((await a.call("list_categories")).isError).toBe(false);
    gatekey.set(a.sub, { permissions: ALL, suspended: true });
    const suspenso = await a.call("list_categories");
    expect(suspenso.isError).toBe(true);
    expect(suspenso.text).toMatch(/suspenso/);
    gatekey.delete(a.sub);
    expect((await a.call("list_categories")).isError).toBe(true);
  });

  test("conta sem login pelo GateKey não usa o agente", async () => {
    const t = setup();
    const userId = await t.run((ctx) => ctx.db.insert("users", { email: "velho@test.dev" }));
    const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, { userId, name: "x" });
    const res = await t.fetch("/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "list_categories", arguments: {} },
      }),
    });
    const body = await res.json();
    expect(body.result?.isError).toBe(true);
    expect(body.result.content[0].text).toMatch(/GateKey/);
  });

  test("lint sem alertas", () => {
    expect(mcp.lint()).toEqual([]);
  });

  test("sem credencial recebe 401", async () => {
    const t = setup();
    const res = await t.fetch("/mcp", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
    });
    expect(res.status).toBe(401);
  });

  test("gasto no cartão fica pendente; à vista hoje fica pago; app vê o mesmo", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.asUser.mutation(api.creditCards.create, {
      name: "Nubank",
      closingDay: 1,
      paymentDay: 8,
    });

    const card = await a.call("add_transaction", {
      type: "despesa",
      name: "Tênis",
      amount: 300,
      card: "nubank",
    });
    expect(card.isError).toBe(false);
    expect(card.data.first.status).toBe("pendente");
    expect(card.data.first.card).toBe("Nubank");

    const cash = await a.call("add_transaction", {
      type: "despesa",
      name: "Padaria",
      amount: 12.5,
    });
    expect(cash.data.first.status).toBe("pago");
    expect(cash.data.first.amount).toBe(12.5);

    const period = parsePeriod(undefined);
    const fromApp = await a.asUser.query(api.transactions.listByPeriod, period);
    expect(fromApp.map((tx) => tx.name)).toContain("Padaria");
  });

  test("parcelado divide o total", async () => {
    const t = setup();
    const a = await newUser(t);
    const r = await a.call("add_transaction", {
      type: "despesa",
      name: "Geladeira",
      amount: 1000,
      installments: 3,
    });
    expect(r.data.occurrences).toBe(3);
    expect(r.data.first.installment).toBe("1/3");
    const all = await t.run((ctx) => ctx.db.query("transactions").collect());
    expect(all.reduce((s, tx) => s + tx.amountCents, 0)).toBe(100000);
  });

  test("nome ambíguo vira erro com opções e nada é gravado", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.asUser.mutation(api.creditCards.create, {
      name: "Nubank PF",
      closingDay: 1,
      paymentDay: 8,
    });
    await a.asUser.mutation(api.creditCards.create, {
      name: "Nubank PJ",
      closingDay: 1,
      paymentDay: 8,
    });
    const r = await a.call("add_transaction", {
      type: "despesa",
      name: "Almoço",
      amount: 40,
      card: "nubank",
    });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("ambíguo");
    expect(r.text).toContain("Nubank PJ");
    const all = await t.run((ctx) => ctx.db.query("transactions").collect());
    expect(all).toHaveLength(0);
  });

  test("um usuário não vê nem altera dados de outro, nem pelo id", async () => {
    const t = setup();
    const a = await newUser(t);
    const b = await newUser(t);
    const created = await a.call("add_transaction", {
      type: "despesa",
      name: "Segredo",
      amount: 99,
    });
    const id = created.data.first.id;

    const list = await b.call("list_transactions", {});
    expect(list.data.transactions).toHaveLength(0);

    const del = await b.call("delete_transaction", { transaction: id });
    expect(del.isError).toBe(true);
    const pay = await b.call("set_transaction_paid", { transaction: id, paid: false });
    expect(pay.isError).toBe(true);

    await expect(
      b.asUser.mutation(api.transactions.deleteTransaction, { id, mode: "single" }),
    ).rejects.toThrow();
    await expect(
      b.asUser.mutation(api.transactions.toggleStatus, { id }),
    ).rejects.toThrow();

    const still = await t.run((ctx) => ctx.db.get(id));
    expect(still?.status).toBe("paid");
  });

  test("marcar o último item conclui a lista e lança a despesa uma vez", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.call("create_shopping_list", { name: "Mercado" });
    await a.call("add_shopping_items", {
      list: "Mercado",
      items: [
        { name: "Arroz", quantity: 2, price: 10 },
        { name: "Leite", price: 5 },
      ],
    });
    const first = await a.call("set_items_purchased", {
      list: "Mercado",
      items: ["Arroz"],
      purchased: true,
    });
    expect(first.data.listStatus).toBe("ativa");
    const last = await a.call("set_items_purchased", {
      list: "Mercado",
      items: ["Leite"],
      purchased: true,
    });
    expect(last.data.listStatus).toBe("concluída");
    expect(last.data.note).toContain("25.00");

    const again = await a.call("set_items_purchased", {
      list: "Mercado",
      items: ["Leite"],
      purchased: true,
    });
    expect(again.isError).toBe(false);
    const expenses = await t.run((ctx) => ctx.db.query("transactions").collect());
    expect(expenses).toHaveLength(1);
    expect(expenses[0].amountCents).toBe(2500);
  });

  test("conexão só de leitura não grava", async () => {
    const t = setup();
    const a = await newUser(t, ["tucano:read"]);
    const read = await a.call("get_month_summary", {});
    expect(read.isError).toBe(false);
    const write = await a.call("add_transaction", {
      type: "despesa",
      name: "x",
      amount: 1,
    });
    expect(write.status === 403 || write.isError).toBe(true);
    const all = await t.run((ctx) => ctx.db.query("transactions").collect());
    expect(all).toHaveLength(0);
  });

  test("Pix do contato soma as despesas pendentes", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.call("manage_contact", {
      action: "create",
      name: "Maria",
      pixKey: "maria@exemplo.com",
    });
    await a.call("add_transaction", {
      type: "despesa",
      name: "Uber",
      amount: 20,
      contact: "Maria",
      paid: false,
    });
    const r = await a.call("get_contact_pending", { contact: "maria" });
    expect(r.data.totalPendingExpenses).toBe(20);
    expect(r.data.pix.total).toBe(20);
    expect(r.data.pix.code).toMatch(/^000201/);
  });
});

describe("datas no fuso de São Paulo", () => {
  test("parseDate usa meio-dia de São Paulo", () => {
    const d = parseDate("2026-03-15");
    expect(new Date(d.ms).toISOString()).toBe("2026-03-15T15:00:00.000Z");
  });

  test("hoje às 23h30 de São Paulo ainda é hoje (em UTC já é amanhã)", () => {
    const lateNight = Date.UTC(2026, 11, 8, 2, 30);
    expect(todayIso(lateNight)).toBe("2026-12-07");
  });

  test("datas inválidas são recusadas", () => {
    expect(() => parseDate("2026-02-30")).toThrow();
    expect(() => parsePeriod("2026-13")).toThrow();
  });
});

describe("faturas pelo MCP", () => {
  test("paga em parte, completa, desfaz e desativa com valor pendente, sempre em reais", async () => {
    const t = setup();
    const a = await newUser(t);
    const cardId = await a.asUser.mutation(api.creditCards.create, {
      name: "Nubank", closingDay: 10, paymentDay: 20, creditLimitCents: 100000,
    });
    await t.run((c) =>
      c.db.insert("transactions", {
        userId: a.userId, type: "expense", name: "Tênis", amountCents: 30000, date: Date.UTC(2025, 0, 5, 15),
        status: "pending", isCredit: true, creditCardId: cardId, isRecurring: false, includeInStats: true,
        competenceMonth: 1, competenceYear: 2025, createdAt: 1,
      }),
    );

    const list = await a.call("list_cards");
    expect(list.data.cards[0]).toMatchObject({
      usedLimit: 300, availableLimit: 700, invoiceToWatch: { month: "2025-01", remaining: 300, overdue: true },
    });
    const payable = await a.call("list_payable_invoices");
    expect(payable.data).toMatchObject({ totalRemaining: 300, invoices: [{ card: "Nubank", month: "2025-01" }] });

    const partial = await a.call("pay_invoice", { card: "nubank", amount: 100.5, date: "2025-01-15" });
    expect(partial.data).toMatchObject({ month: "2025-01", status: "parcial", paid: 100.5, remaining: 199.5 });
    expect((await a.call("pay_invoice", { card: "nubank", amount: 200 })).isError).toBe(true);

    const off = await a.call("manage_card", { action: "deactivate", card: "nubank" });
    expect(off.data.remaining).toBe(199.5);
    const full = await a.call("pay_invoice", { card: "nubank", month: "2025-01" });
    expect(full.data).toMatchObject({ status: "paga", paidNow: 199.5, paidCount: 1 });

    const invoice = await a.call("get_invoice", { card: "nubank", month: "2025-01" });
    expect(invoice.data.payments.map((p) => [p.amount, p.canUndo])).toEqual([[100.5, false], [199.5, true]]);
    expect(invoice.data.payments[0].date).toBe("2025-01-15");
    const undone = await a.call("undo_invoice_payment", { payment: full.data.paymentId });
    expect(undone.data).toMatchObject({ status: "parcial", undoneAmount: 199.5, reopenedCount: 1, remaining: 199.5 });

    const b = await newUser(t);
    expect((await b.call("undo_invoice_payment", { payment: partial.data.paymentId })).isError).toBe(true);

    expect((await a.call("manage_card", { action: "reactivate", card: "nubank" })).isError).toBe(false);
    expect((await a.call("manage_card", { action: "update", card: "nubank", limit: 0 })).isError).toBe(false);
    const after = (await a.call("list_cards")).data.cards[0];
    expect(after).toMatchObject({ active: true, name: "Nubank", closingDay: 10 });
    expect(after.limit).toBeUndefined();
  });
});
