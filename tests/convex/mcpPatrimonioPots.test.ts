// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import mcpTest from "@convex-dev/mcp/test";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ALL, asGateKeyUser, installFakeGateKey } from "./gatekeyFake";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import { potTools } from "../../convex/mcpPatrimonio/pots";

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

async function newUser(t, gkScopes = ALL) {
  const userId = await t.run((ctx) => ctx.db.insert("users", { email: `${Math.random()}@test.dev` }));
  await asGateKeyUser(t, userId, gkScopes);
  const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, { userId, name: "test" });
  const call = async (name, args = {}) => {
    const res = await t.fetch("/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const body = await res.json();
    const text = body.result?.content?.[0]?.text;
    let data;
    try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
    return { text, data, isError: !!body.result?.isError };
  };
  return { userId, call };
}

function setup() {
  const t = convexTest(schema, modules);
  mcpTest.register(t);
  return t;
}

describe("MCP dos potes e do patrimônio líquido", () => {
  test("registra as 10 tools; as que mexem em dinheiro ou apagam são destrutivas", () => {
    expect(Object.keys(potTools).sort()).toEqual([
      "add_deposit", "cancel_withdrawal", "get_net_worth", "list_pots", "manage_investment",
      "manage_loan", "manage_pot", "request_withdrawal", "set_active_goal", "update_balances",
    ]);
    for (const name of ["manage_pot", "manage_investment", "manage_loan", "request_withdrawal", "cancel_withdrawal"]) {
      expect(potTools[name].annotations.destructiveHint).toBe(true);
      expect(potTools[name].description).toMatch(/[Cc]onfirme antes/);
    }
    expect(potTools.list_pots.annotations.readOnlyHint).toBe(true);
    expect(potTools.get_net_worth.annotations.readOnlyHint).toBe(true);
  });

  test("manage_pot cria meta, edita por nome e arquiva; set_active_goal troca a ativa", async () => {
    const t = setup();
    const a = await newUser(t);
    const viagem = await a.call("manage_pot", { action: "create", name: "Viagem", target: 5000 });
    expect(viagem.isError).toBe(false);
    await a.call("manage_pot", { action: "create", name: "Moto", target: 12000.5 });
    let list = await a.call("list_pots");
    expect(list.data.map((p) => [p.name, p.status, p.target])).toEqual([
      ["Reserva de emergência", "active", 0], ["Viagem", "active", 5000], ["Moto", "queued", 12000.5],
    ]);
    await a.call("set_active_goal", { goal: "moto" });
    await a.call("manage_pot", { action: "update", pot: "Moto", name: "Moto nova", target: 13000 });
    list = await a.call("list_pots");
    expect(list.data.find((p) => p.name === "Moto nova")).toMatchObject({ status: "active", target: 13000 });
    expect(list.data.find((p) => p.name === "Viagem").status).toBe("queued");
    const arch = await a.call("manage_pot", { action: "archive", pot: "Viagem" });
    expect(arch.isError).toBe(false);
    list = await a.call("list_pots");
    expect(list.data.map((p) => p.name)).not.toContain("Viagem");
  });

  test("nome ambíguo ou inexistente vira erro com opções e nada é gravado", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.call("manage_pot", { action: "create", name: "Viagem Japão", target: 100 });
    await a.call("manage_pot", { action: "create", name: "Viagem Chile", target: 100 });
    const r = await a.call("add_deposit", { pot: "viagem", amount: 10 });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/ambíguo/);
    const none = await a.call("add_deposit", { pot: "carro", amount: 10 });
    expect(none.text).toMatch(/não foi encontrado/);
    expect(await t.run((c) => c.db.query("potMovements").collect())).toHaveLength(0);
  });

  test("add_deposit soma em reais e dá XP; request_withdrawal espera e cancel_withdrawal cancela", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.call("manage_pot", { action: "create", name: "Viagem", target: 1000 });
    const dep = await a.call("add_deposit", { pot: "Viagem", amount: 300.5 });
    expect(dep.data).toMatchObject({ balanceCents: 30050, xpAwarded: 25 });
    const w = await a.call("request_withdrawal", { pot: "Viagem", amount: 50, reason: "conserto do carro" });
    expect(w.data.status).toBe("waiting");
    const list = await a.call("list_pots");
    expect(list.data.find((p) => p.name === "Viagem").pendingMovements[0]).toMatchObject({ amount: 50, status: "waiting", reason: "conserto do carro" });
    const noReason = await a.call("request_withdrawal", { pot: "Viagem", amount: 5, reason: " " });
    expect(noReason.isError).toBe(true);
    const cancel = await a.call("cancel_withdrawal", { withdrawal: "Viagem" });
    expect(cancel.isError).toBe(false);
    const again = await a.call("cancel_withdrawal", { withdrawal: "Viagem" });
    expect(again.isError).toBe(true);
  });

  test("retirada de emergência sai na hora", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.call("manage_pot", { action: "create", name: "Viagem", target: 1000 });
    await a.call("add_deposit", { pot: "Viagem", amount: 300 });
    const w = await a.call("request_withdrawal", { pot: "Viagem", amount: 100, reason: "hospital", kind: "emergency" });
    expect(w.data).toMatchObject({ status: "confirmed", balanceCents: 20000 });
  });

  test("investimentos, conta corrente, empréstimo, saldos em lote e patrimônio líquido", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.call("manage_investment", { action: "create", name: "CDB", kind: "fixed_income", balance: 1000, institution: "Banco" });
    await a.call("manage_investment", { action: "create", name: "Conta Nubank", kind: "checking", balance: 200 });
    await a.call("manage_loan", { action: "create", name: "Carro", balance: 500, monthlyPayment: 50, remainingInstallments: 10 });
    const up = await a.call("update_balances", {
      investments: [{ investment: "cdb", balance: 1500 }, { investment: "nubank", balance: 300 }],
      loans: [{ loan: "carro", balance: 450 }],
    });
    expect(up.data).toMatchObject({ updated: 3, xpAwarded: 10 });
    const nw = await a.call("get_net_worth");
    expect(nw.data).toMatchObject({
      net: 1350, assets: 1800, debts: 450,
      breakdown: { investments: 1500, checking: 300, loans: 450 },
    });
    expect(nw.data.loans[0]).toMatchObject({ name: "Carro", monthlyPayment: 50, remainingInstallments: 10 });
    await a.call("manage_investment", { action: "update", investment: "CDB", balance: 2000 });
    await a.call("manage_loan", { action: "deactivate", loan: "Carro" });
    await a.call("manage_investment", { action: "deactivate", investment: "Conta Nubank" });
    const after = await a.call("get_net_worth");
    expect(after.data).toMatchObject({ net: 2000, debts: 0 });
  });

  test("update_balances é tudo ou nada", async () => {
    const t = setup();
    const a = await newUser(t);
    await a.call("manage_investment", { action: "create", name: "CDB", kind: "fixed_income", balance: 100 });
    const r = await a.call("update_balances", { investments: [{ investment: "cdb", balance: 999 }, { investment: "fantasma", balance: 1 }] });
    expect(r.isError).toBe(true);
    const nw = await a.call("get_net_worth");
    expect(nw.data.breakdown.investments).toBe(100);
  });

  test("um usuário não vê nem altera dados de outro", async () => {
    const t = setup();
    const a = await newUser(t);
    const b = await newUser(t);
    await a.call("manage_pot", { action: "create", name: "Meta A", target: 100 });
    const potId = (await t.run((c) => c.db.query("savingsPots").collect())).find((p) => p.name === "Meta A")._id;
    expect((await b.call("list_pots")).data).toEqual([]);
    const r = await b.call("add_deposit", { pot: potId, amount: 5 });
    expect(r.isError).toBe(true);
  });

  test("conexão só de leitura lê mas não grava", async () => {
    const t = setup();
    const a = await newUser(t, ["tucano:read"]);
    expect((await a.call("list_pots")).isError).toBe(false);
    expect((await a.call("get_net_worth")).isError).toBe(false);
    const w = await a.call("manage_pot", { action: "create", name: "X", target: 10 });
    expect(w.isError).toBe(true);
    expect(w.text).toMatch(/permissão/);
  });
});
