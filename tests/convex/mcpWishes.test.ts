// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import mcpTest from "@convex-dev/mcp/test";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ALL, asGateKeyUser, installFakeGateKey } from "./gatekeyFake";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";

const modules = import.meta.glob("../../convex/**/*.ts");
const FAR = Date.now() + 30 * 24 * 60 * 60 * 1000;

beforeEach(() => installFakeGateKey());
beforeAll(() => {
  process.env.CONVEX_SITE_URL = "https://example.convex.site";
  process.env.MCP_CONSENT_URL = "https://example.com/mcp/consent";
});
afterAll(() => {
  delete process.env.CONVEX_SITE_URL;
  delete process.env.MCP_CONSENT_URL;
});

async function setup(scopes = ALL) {
  const t = convexTest(schema, modules);
  mcpTest.register(t);
  const userId = await t.run((c) => c.db.insert("users", { email: `${Math.random()}@test.dev` }));
  await asGateKeyUser(t, userId, scopes);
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
    try {
      data = text ? JSON.parse(text) : undefined;
    } catch {
      data = undefined;
    }
    return { text, data, isError: !!body.result?.isError };
  };
  const pot = (extra = {}) =>
    t.run((c) =>
      c.db.insert("savingsPots", {
        userId, name: "Reserva", kind: "emergency", status: "active",
        targetCents: 100000, balanceCents: 0, builtMaxCents: 0, createdAt: 1, updatedAt: 1, ...extra,
      }),
    );
  const ripen = () => t.mutation(internal.patrimonio.wishes.markDueWishes, { nowMs: FAR });
  return { t, userId, call, pot, ripen };
}

describe("tools da sala de espera", () => {
  test("add_wish registra em reais com o prazo da faixa", async () => {
    const { t, call } = await setup();
    const r = await call("add_wish", { name: "Fone", amount: 150.5, trigger: "anuncio", note: "https://loja/fone" });
    expect(r.isError).toBe(false);
    expect(r.data).toMatchObject({ name: "Fone", amount: 150.5, waitHours: 72 });
    const wish = await t.run((c) => c.db.query("wishes").first());
    expect(wish).toMatchObject({ amountCents: 15050, triggerNote: "https://loja/fone", tier: "medium" });
  });

  test("add_wish exige permissão de escrita", async () => {
    const { call } = await setup(["tucano:read"]);
    const r = await call("add_wish", { name: "Fone", amount: 10, trigger: "outro" });
    expect(r.isError).toBe(true);
  });

  test("list_wishes separa aguardando e vencidas em reais", async () => {
    const { call, ripen } = await setup();
    await call("add_wish", { name: "Livro", amount: 40, trigger: "tedio" });
    await ripen();
    await call("add_wish", { name: "Jogo", amount: 300, trigger: "estresse" });
    const r = await call("list_wishes");
    expect(r.data.due).toMatchObject([{ name: "Livro", amount: 40, suggestedTransfer: 40, minTransfer: 4 }]);
    expect(r.data.waiting).toMatchObject([{ name: "Jogo", amount: 300 }]);
    expect(r.data.waiting[0].releaseAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  test("decide_wish por nome: desisti sugere transferência no pote da vez", async () => {
    const { call, pot, ripen } = await setup();
    await pot();
    await call("add_wish", { name: "Tênis de corrida", amount: 80, trigger: "anuncio" });
    await ripen();
    const r = await call("decide_wish", { wish: "tênis", decision: "give_up" });
    expect(r.isError).toBe(false);
    expect(r.data.transfer).toMatchObject({ suggested: 80, minimum: 8, pot: "Reserva" });
  });

  test("decide_wish recusa vontade ainda na espera", async () => {
    const { call } = await setup();
    await call("add_wish", { name: "Fone", amount: 80, trigger: "outro" });
    const r = await call("decide_wish", { wish: "Fone", decision: "buy" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/sala de espera/);
  });

  test("decide_wish com pergaminho por nome", async () => {
    const { t, userId, call } = await setup();
    await t.run((c) => c.db.insert("rewards", { userId, kind: "scroll", name: "Pergaminho do inverno", maxCents: 20000, createdAt: 1 }));
    await call("add_wish", { name: "Pizza", amount: 90, trigger: "tedio" });
    const r = await call("decide_wish", { wish: "Pizza", decision: "scroll", scroll: "inverno" });
    expect(r.isError).toBe(false);
    expect((await t.run((c) => c.db.query("wishes").first())).status).toBe("scroll");
  });

  test("list_pending_transfers, redirect_transfer e confirm_transfer", async () => {
    const { t, call, pot, ripen } = await setup();
    await pot();
    const goal = await pot({ name: "Viagem", kind: "goal" });
    await call("add_wish", { name: "Fone", amount: 80, trigger: "outro" });
    await ripen();
    await call("decide_wish", { wish: "Fone", decision: "give_up" });

    const pending = await call("list_pending_transfers");
    expect(pending.data.transfers).toMatchObject([{ wish: "Fone", pot: "Reserva", suggested: 80, minimum: 8 }]);
    expect(pending.data.pots.map((p) => p.name).sort()).toEqual(["Reserva", "Viagem"]);

    const moved = await call("redirect_transfer", { transfer: "Fone", pot: "Viagem" });
    expect(moved.isError).toBe(false);

    const low = await call("confirm_transfer", { transfer: "Fone", amount: 7 });
    expect(low.isError).toBe(true);
    expect(low.text).toMatch(/mínimo/);

    const ok = await call("confirm_transfer", { transfer: "Fone", amount: 50 });
    expect(ok.isError).toBe(false);
    expect(ok.data).toMatchObject({ amount: 50, pot: "Viagem", potBalance: 50 });
    expect((await t.run((c) => c.db.get(goal))).balanceCents).toBe(5000);
    expect((await call("list_pending_transfers")).data.transfers).toEqual([]);
  });

  test("confirm_transfer sem valor usa o valor inteiro", async () => {
    const { call, pot, ripen } = await setup();
    await pot();
    await call("add_wish", { name: "Fone", amount: 80, trigger: "outro" });
    await ripen();
    await call("decide_wish", { wish: "Fone", decision: "give_up" });
    const ok = await call("confirm_transfer", { transfer: "Fone" });
    expect(ok.data).toMatchObject({ amount: 80 });
  });
});
