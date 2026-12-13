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

const GAME_TOOLS = [
  "get_hero", "get_bestiary", "list_rewards", "manage_season", "get_active_season",
  "get_chronicle", "get_patrimonio_settings", "update_patrimonio_settings",
  "get_weekly_review", "complete_review_step", "open_chest",
];

describe("MCP do jogo do Patrimônio", () => {
  test("todas as tools do jogo e da revisão estão no servidor, com descrição", async () => {
    const { rpc } = await newUser();
    const list = await rpc("tools/list", {});
    const byName = Object.fromEntries(list.result.tools.map((x) => [x.name, x]));
    for (const name of GAME_TOOLS) expect(byName[name]?.description, name).toBeTruthy();
    expect(byName.open_chest.description).toMatch(/[Cc]onfirme/);
    expect(byName.manage_season.description).toMatch(/não invente/i);
  });

  test("get_hero devolve nível e XP", async () => {
    const { call } = await newUser();
    const r = await call("get_hero");
    expect(r.isError).toBe(false);
    expect(r.data).toMatchObject({ xp: 0, level: 1, seasonEncountersWon: 0 });
  });

  test("configurações: lê padrões e grava em reais", async () => {
    const { call } = await newUser();
    expect((await call("get_patrimonio_settings")).data).toMatchObject({ funBudgetCents: 0, reserveMonths: 6 });
    const u = await call("update_patrimonio_settings", { funBudget: 400, scrollMax: 150.5, reserveMonths: 8 });
    expect(u.isError).toBe(false);
    expect(u.data).toMatchObject({ funBudgetCents: 40000, scrollMaxCents: 15050, reserveMonths: 8 });
    const e = await call("update_patrimonio_settings", { essentialMonthly: 1920, reserveMonths: 6 });
    expect(e.data).toMatchObject({ essentialMonthlyCents: 192000, reserveBasis: "essential", reserveTargetCents: 1152000 });
    const bad = await call("update_patrimonio_settings", { reserveMonths: 99 });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/meses/);
  });

  test("somente leitura não grava", async () => {
    const { call } = await newUser(["tucano:read"]);
    expect((await call("get_hero")).isError).toBe(false);
    expect((await call("update_patrimonio_settings", { funBudget: 10 })).isError).toBe(true);
  });

  test("temporada: cria, lê, encerra e aparece na crônica", async () => {
    const { call } = await newUser();
    const c = await call("manage_season", {
      action: "create", title: "Inverno", boss: "Dragão", startsAt: "2026-01-15",
      chapters: [{ title: "Cap 1", text: "Início" }], items: [{ name: "Escudo" }],
    });
    expect(c.isError).toBe(false);
    expect(c.data).toMatchObject({ number: 1, title: "Inverno", status: "active" });
    expect((await call("get_active_season")).data.id).toBe(c.data.id);
    const u = await call("manage_season", { action: "update", boss: "Hidra" });
    expect(u.data.boss).toBe("Hidra");
    const f = await call("manage_season", { action: "finish" });
    expect(f.data.status).toBe("finished");
    expect((await call("get_chronicle")).data.map((s) => s.id)).toEqual([c.data.id]);
    const none = await call("get_active_season");
    expect(none.isError).toBe(false);
    const bad = await call("manage_season", { action: "create", title: "X", boss: "Y", startsAt: "15/01/2026" });
    expect(bad.isError).toBe(true);
  });

  test("bestiário e inventário", async () => {
    const { call } = await newUser();
    const b = await call("get_bestiary");
    expect(b.data.entries).toHaveLength(4);
    const r = await call("list_rewards");
    expect(r.data).toEqual({ inventory: [], scrolls: [], funBudgetLeftCents: 0 });
  });

  test("revisão: passos pela tool e baú sem id abre o da vez", async () => {
    const { t, userId, call } = await newUser();
    expect((await call("get_weekly_review")).data).toMatchObject({ status: "not_started", id: null });
    const early = await call("open_chest");
    expect(early.isError).toBe(true);
    expect(early.text).toMatch(/baú/);
    expect((await call("complete_review_step", { step: "bestiary" })).isError).toBe(true);
    await call("complete_review_step", { step: "transfers" });
    await call("complete_review_step", { step: "balances" });
    const s = await call("complete_review_step", { step: "bestiary" });
    expect(s.data.steps).toMatchObject({ transfersConfirmed: true, balancesUpdated: true, bestiarySeen: true, chestOpened: false });
    const o = await call("open_chest");
    expect(o.isError).toBe(false);
    expect(o.data).toMatchObject({ reviewDone: true, xpAwarded: 50 });
    const again = await call("open_chest", { reviewId: s.data.id });
    expect(again.isError).toBe(true);
    expect(again.text).toMatch(/já foi aberto/);
    const old = await t.run((c) =>
      c.db.insert("weeklyReviews", {
        userId, weekStart: "2020-01-05", status: "open", transfersConfirmedAt: 1, balancesUpdatedAt: 1, bestiarySeenAt: 1, createdAt: 1,
      }),
    );
    const o2 = await call("open_chest");
    expect(o2.isError).toBe(false);
    expect(await t.run((c) => c.db.get(old))).toMatchObject({ status: "done" });
    expect(weekStartFor(Date.now())).toBe((await call("get_weekly_review")).data.weekStart);
  });
});
