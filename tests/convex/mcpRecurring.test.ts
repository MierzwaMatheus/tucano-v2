// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import mcpTest from "@convex-dev/mcp/test";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { asGateKeyUser, installFakeGateKey } from "./gatekeyFake";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";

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

async function newUser() {
  const t = convexTest(schema, modules);
  mcpTest.register(t);
  const userId = await t.run((ctx) => ctx.db.insert("users", { email: "m@test.dev" }));
  const asUser = await asGateKeyUser(t, userId);
  const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, { userId, name: "test" });
  const rpc = async (method, params) => {
    const res = await t.fetch("/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    return await res.json();
  };
  const call = async (name, args = {}) => {
    const body = await rpc("tools/call", { name, arguments: args });
    const text = body.result?.content?.[0]?.text;
    let data;
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    return { text, data, isError: !!body.result?.isError };
  };
  return { t, asUser, call, rpc };
}

describe("MCP das recorrências", () => {
  test("tools novas existem e a renovação saiu", async () => {
    const { rpc } = await newUser();
    const names = (await rpc("tools/list", {})).result.tools.map((x) => x.name);
    for (const name of ["list", "get", "create", "update", "pause", "resume", "cancel"])
      expect(names).toContain(`${name}_recurring`);
    expect(names).not.toContain("renew_recurring");
  });

  test("cria, reajusta, pausa, retoma e cancela com valores em reais", async () => {
    const { asUser, call } = await newUser();
    await asUser.mutation(api.creditCards.create, { name: "Nubank", closingDay: 5, paymentDay: 12 });
    const made = await call("create_recurring", { type: "despesa", name: "Netflix", amount: 55.9, subscription: true });
    expect(made.data.recurring).toMatchObject({ name: "Netflix", amount: 55.9, situation: "ativa", subscription: true });

    const list = await call("list_recurring");
    expect(list.data.totals.subscriptions).toEqual({ count: 1, perMonth: 55.9, perYear: 670.8 });

    const up = await call("update_recurring", { recurring: "netflix", amount: 59.9, card: "nubank" });
    expect(up.data.before.amount).toBe(55.9);
    expect(up.data.after.amount).toBe(59.9);

    const detail = await call("get_recurring", { recurring: "Netflix" });
    expect(detail.data.history).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ change: "valor", before: 55.9, after: 59.9 }),
        expect.objectContaining({ change: "cartão", before: null, after: "Nubank" }),
      ]),
    );
    const off = await call("update_recurring", { recurring: "Netflix", card: "nenhum" });
    expect(off.data.after.card).toBeUndefined();

    expect((await call("pause_recurring", { recurring: "Netflix" })).data.recurring.situation).toBe("pausada");
    expect((await call("resume_recurring", { recurring: "Netflix" })).data.createdMonths).toBe(12);
    const gone = await call("cancel_recurring", { recurring: "Netflix" });
    expect(gone.data).toMatchObject({ removedPending: 12, recurring: { situation: "cancelada" } });
    expect((await call("list_recurring")).data.recurring).toEqual([]);
    expect((await call("list_recurring", { includeCancelled: true })).data.recurring).toHaveLength(1);
  });

  test("add_transaction recorrente cria a regra e responde com o primeiro mês", async () => {
    const { t, call } = await newUser();
    const r = await call("add_transaction", { type: "despesa", name: "Internet", amount: 100, recurring: true });
    expect(r.data).toMatchObject({ occurrences: 12, first: { name: "Internet", status: "pago", recurring: true } });
    expect(await t.run((c) => c.db.query("recurringRules").collect())).toHaveLength(1);
    const paid = await call("set_transaction_paid", { transaction: "Internet", paid: false });
    expect(paid.data.changed).toBe(true);
    expect(paid.data.renewal).toBeUndefined();
  });

  test("alteração vazia e nome desconhecido voltam como erro", async () => {
    const { call } = await newUser();
    expect((await call("get_recurring", { recurring: "Nada" })).isError).toBe(true);
    await call("create_recurring", { type: "despesa", name: "Luz", amount: 10 });
    expect((await call("update_recurring", { recurring: "Luz" })).text).toMatch(/Nada para alterar/);
  });
});
