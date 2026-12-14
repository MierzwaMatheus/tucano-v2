// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import mcpTest from "@convex-dev/mcp/test";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ALL, asGateKeyUser, installFakeGateKey } from "./gatekeyFake";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import { weekStartFor } from "../../convex/lib/patrimonio";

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

async function newUser(gkScopes = ALL) {
  const t = convexTest(schema, modules);
  mcpTest.register(t);
  const userId = await t.run((ctx) => ctx.db.insert("users", { email: `${Math.random()}@test.dev` }));
  await asGateKeyUser(t, userId, gkScopes);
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
  return { t, userId, call, rpc };
}

const TOOLS = [
  "manage_envelope", "list_envelopes", "get_envelope", "link_transactions",
  "unlink_transaction", "get_envelope_summary", "manage_envelope_type",
];

const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

async function seedInstallments(t, userId, count, totalCents, name = "TV") {
  return t.run(async (c) => {
    const groupId = "grp-" + name;
    const ids = [];
    for (let i = 0; i < count; i++) {
      ids.push(
        await c.db.insert("transactions", {
          userId, type: "expense", name, amountCents: totalCents / count,
          date: Date.UTC(2025, 11, 13, 15), status: "pending", isCredit: false,
          isRecurring: false, includeInStats: true,
          competenceMonth: ((11 + i) % 12) + 1, competenceYear: 2025 + Math.floor((11 + i) / 12),
          installmentGroupId: groupId, installmentNumber: i + 1, totalInstallments: count,
          createdAt: 1,
        }),
      );
    }
    return ids;
  });
}

describe("MCP dos envelopes", () => {
  test("tools estão no servidor e carregam a regra de só vincular com o sim", async () => {
    const { rpc } = await newUser();
    const list = await rpc("tools/list", {});
    const byName = Object.fromEntries(list.result.tools.map((x) => [x.name, x]));
    for (const name of TOOLS) expect(byName[name]?.description, name).toBeTruthy();
    for (const name of ["add_transaction", "manage_envelope", "list_envelopes", "link_transactions"]) {
      expect(byName[name].description, name).toMatch(/nenhum lançamento entra num envelope sozinho/i);
    }
    expect(byName.add_transaction.inputSchema.properties.envelope).toBeTruthy();
    expect(byName.manage_envelope.description).toMatch(/confirme antes/i);
  });

  test("instruções do servidor explicam envelope e a regra de sugerir", async () => {
    const { rpc } = await newUser();
    const init = await rpc("initialize", {
      protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" },
    });
    const text = init.result.instructions;
    expect(text).toMatch(/Envelope: agrupa/);
    expect(text).toMatch(/SUGIRA/);
  });

  test("cria envelope com tipo novo, reaproveita o tipo existente e lista abertos", async () => {
    const { call } = await newUser();
    const a = await call("manage_envelope", { action: "create", name: "Saída 13/12", type: "Saída com amigos" });
    expect(a.isError).toBe(false);
    expect(a.data.typeCreated).toBe(true);
    expect(a.data.envelope).toMatchObject({ name: "Saída 13/12", type: "Saída com amigos", status: "aberto", date: TODAY, net: 0 });
    const b = await call("manage_envelope", { action: "create", name: "Saída 20/12", type: "saida com amigos", date: "2025-12-20" });
    expect(b.data.typeCreated).toBe(false);
    expect(b.data.envelope.type).toBe("Saída com amigos");
    const types = await call("manage_envelope_type", { action: "list" });
    expect(types.data).toHaveLength(1);
    const open = await call("list_envelopes");
    expect(open.data.scope).toBe("abertos");
    expect(open.data.envelopes.map((e) => e.name).sort()).toEqual(["Saída 13/12", "Saída 20/12"]);
  });

  test("add_transaction com envelope por nome grava em reais e o envelope soma", async () => {
    const { call } = await newUser();
    await call("manage_envelope", { action: "create", name: "Natal em família", type: "Natal" });
    const r = await call("add_transaction", { type: "despesa", name: "Presente", amount: 45.9, envelope: "natal" });
    expect(r.isError).toBe(false);
    expect(r.data.first.envelope).toBe("Natal em família");
    await call("add_transaction", { type: "receita", name: "Reembolso", amount: 10.4, envelope: "Natal em família" });
    const e = await call("get_envelope", { envelope: "Natal" });
    expect(e.data).toMatchObject({ expenses: 45.9, income: 10.4, net: 35.5, transactionCount: 2 });
    expect(e.data.transactions.map((x) => x.name).sort()).toEqual(["Presente", "Reembolso"]);
    expect(e.data.pendingTransactions).toEqual([]);
  });

  test("add_transaction sem envelope não vincula e envelope inexistente não grava nada", async () => {
    const { call } = await newUser();
    await call("manage_envelope", { action: "create", name: "Natal", type: "Natal" });
    await call("add_transaction", { type: "despesa", name: "Mercado", amount: 30 });
    expect((await call("get_envelope", { envelope: "Natal" })).data.transactionCount).toBe(0);
    const bad = await call("add_transaction", { type: "despesa", name: "X", amount: 5, envelope: "Páscoa" });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/não foi encontrado.*Nada foi gravado/);
  });

  test("nome ambíguo de envelope lista as opções", async () => {
    const { call } = await newUser();
    await call("manage_envelope", { action: "create", name: "Saída 13/12", type: "Saída" });
    await call("manage_envelope", { action: "create", name: "Saída 20/12", type: "Saída" });
    const r = await call("get_envelope", { envelope: "Saída" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/é ambíguo/);
    expect(r.text).toMatch(/Saída 13\/12 \(id /);
    expect(r.text).toMatch(/Saída 20\/12 \(id /);
  });

  test("recorrente não entra em envelope ao lançar", async () => {
    const { call } = await newUser();
    await call("manage_envelope", { action: "create", name: "Natal", type: "Natal" });
    const r = await call("add_transaction", { type: "despesa", name: "Netflix", amount: 55, recurring: true, envelope: "Natal" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/recorrente/i);
  });

  test("vincula parcelado inteiro, mostra pendências e desvincula por nome", async () => {
    const { t, userId, call } = await newUser();
    await seedInstallments(t, userId, 3, 3000);
    await call("manage_envelope", { action: "create", name: "Viagem", type: "Viagem" });
    const link = await call("link_transactions", { envelope: "Viagem", transactions: ["TV"], month: "2025-12" });
    expect(link.isError).toBe(false);
    expect(link.data.linked).toBe(3);
    expect(link.data.envelope).toMatchObject({ expenses: 30, net: 30, pending: 30, pendingCount: 3 });
    const detail = await call("get_envelope", { envelope: "Viagem" });
    expect(detail.data.pendingTransactions).toHaveLength(3);
    expect(detail.data.transactions[0].installment).toBe("1/3");
    const un = await call("unlink_transaction", { transaction: "TV", month: "2025-12" });
    expect(un.data.unlinked).toBe(3);
    expect((await call("get_envelope", { envelope: "Viagem" })).data.transactionCount).toBe(0);
  });

  test("cria envelope já com lançamentos", async () => {
    const { t, userId, call } = await newUser();
    const [id] = await seedInstallments(t, userId, 1, 5000, "Jantar");
    const r = await call("manage_envelope", { action: "create", name: "Saída", type: "Saída", transactions: [id] });
    expect(r.isError).toBe(false);
    expect(r.data.envelope).toMatchObject({ transactionCount: 1, expenses: 50 });
  });

  test("editar, fechar, reabrir e apagar desvincula sem apagar o lançamento", async () => {
    const { t, userId, call } = await newUser();
    const [id] = await seedInstallments(t, userId, 1, 2000, "Bar");
    await call("manage_envelope", { action: "create", name: "Saída", type: "Saída", transactions: [id], description: "bar" });
    const up = await call("manage_envelope", { action: "update", envelope: "Saída", name: "Saída 13/12", type: "Amigos", description: "" });
    expect(up.data.envelope).toMatchObject({ name: "Saída 13/12", type: "Amigos" });
    expect(up.data.envelope.description).toBeUndefined();
    const closed = await call("manage_envelope", { action: "close", envelope: "Saída 13/12" });
    expect(closed.data.envelope.status).toBe("fechado");
    expect((await call("list_envelopes")).data.envelopes).toHaveLength(0);
    const reopened = await call("manage_envelope", { action: "reopen", envelope: "Saída 13/12" });
    expect(reopened.data.envelope.status).toBe("aberto");
    const del = await call("manage_envelope", { action: "delete", envelope: "Saída 13/12" });
    expect(del.data.unlinkedTransactions).toBe(1);
    expect(await t.run((c) => c.db.get(id))).toMatchObject({ name: "Bar" });
    expect((await t.run((c) => c.db.get(id))).envelopeId).toBeUndefined();
  });

  test("lista por ano e por tipo+ano e resume o ano por tipo", async () => {
    const { t, userId, call } = await newUser();
    const [a] = await seedInstallments(t, userId, 1, 10000, "A");
    const [b] = await seedInstallments(t, userId, 1, 30000, "B");
    await call("manage_envelope", { action: "create", name: "Saída 1", type: "Saída", date: "2025-12-13", transactions: [a] });
    await call("manage_envelope", { action: "create", name: "Saída 2", type: "Saída", date: "2025-11-01", transactions: [b] });
    await call("manage_envelope", { action: "create", name: "Viagem", type: "Viagem", date: "2025-07-01" });
    await call("manage_envelope", { action: "create", name: "Antigo", type: "Saída", date: "2024-05-01" });
    const year = await call("list_envelopes", { year: 2025 });
    expect(year.data.envelopes).toHaveLength(3);
    const typed = await call("list_envelopes", { type: "saída", year: 2025 });
    expect(typed.data.envelopes.map((e) => e.name)).toEqual(["Saída 1", "Saída 2"]);
    const summary = await call("get_envelope_summary", { year: 2025 });
    expect(summary.data).toMatchObject({ year: 2025, envelopeCount: 3, total: 400, openCount: 3 });
    const saida = summary.data.types.find((x) => x.type === "Saída");
    expect(saida).toMatchObject({ envelopeCount: 2, total: 400, average: 200 });
    expect(saida.largest).toMatchObject({ name: "Saída 2", net: 300 });
  });

  test("tipos: criar, renomear, arquivar e reativar", async () => {
    const { call } = await newUser();
    const created = await call("manage_envelope_type", { action: "create", name: "Viagem" });
    expect(created.data.name).toBe("Viagem");
    const dup = await call("manage_envelope_type", { action: "create", name: "viagem" });
    expect(dup.isError).toBe(true);
    const renamed = await call("manage_envelope_type", { action: "rename", type: "Viag", name: "Viagens" });
    expect(renamed.data.name).toBe("Viagens");
    await call("manage_envelope_type", { action: "archive", type: "Viagens" });
    expect((await call("manage_envelope_type", { action: "list" })).data).toHaveLength(0);
    expect((await call("manage_envelope_type", { action: "list", includeArchived: true })).data[0].archived).toBe(true);
    const back = await call("manage_envelope_type", { action: "reactivate", type: "Viagens" });
    expect(back.data.archived).toBe(false);
  });

  test("envelopes de outro usuário não aparecem nem se resolvem", async () => {
    const a = await newUser();
    await a.call("manage_envelope", { action: "create", name: "Segredo", type: "X" });
    const b = await newUser();
    expect((await b.call("list_envelopes")).data.envelopes).toHaveLength(0);
    expect((await b.call("get_envelope", { envelope: "Segredo" })).isError).toBe(true);
  });
});
