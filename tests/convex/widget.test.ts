// @ts-nocheck
/// <reference types="vite/client" />
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { sha256 } from "../../convex/lib/widgetCrypto";
import { day, financeSetup } from "./financeFake";
import { asGateKeyUser, gatekey, installFakeGateKey } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const VERIFIER = "v".repeat(43);

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(day(2026, 3, 25));
  installFakeGateKey();
  process.env.CONVEX_SITE_URL = "https://example.convex.site";
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function setup() {
  const base = await financeSetup(modules);
  const { t, asUser, categoryId, insertTx } = base;
  await asUser.mutation(api.categoryLimits.set, { categoryId, limitCents: 10000 });
  await insertTx({ categoryId, amountCents: 8500, date: day(2026, 3, 20) });
  const authorize = async () => asUser.mutation(api.widget.authorize, { challenge: await sha256(VERIFIER) });
  const exchange = (code, verifier = VERIFIER) =>
    t.fetch("/widget/token", { method: "POST", body: JSON.stringify({ code, verifier, name: "Galaxy" }) });
  const connect = async () => (await (await exchange(await authorize())).json()).token;
  const read = (token) => t.fetch("/widget/limits", { headers: { Authorization: `Bearer ${token}` } });
  return { ...base, authorize, exchange, connect, read };
}

test("conecta e lê só os limites do mês", async () => {
  const { connect, read, asUser } = await setup();
  const res = await read(await connect());
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({
    month: "2026-03",
    limits: [{ name: "Mercado", icon: "", limitCents: 10000, usedCents: 8500 }],
  });
  expect(await asUser.query(api.widget.list)).toMatchObject([{ name: "Galaxy", lastUsedAt: Date.now() }]);
});

test("código vale uma vez, por 5 minutos e só para quem pediu", async () => {
  const { authorize, exchange } = await setup();
  const code = await authorize();
  expect((await exchange(code)).status).toBe(200);
  expect((await exchange(code)).status).toBe(400);
  expect((await exchange(await authorize(), "x".repeat(43))).status).toBe(400);
  const late = await authorize();
  vi.setSystemTime(Date.now() + 6 * 60_000);
  expect((await exchange(late)).status).toBe(400);
});

test("sem token, desconectado ou sem acesso no GateKey não lê nada", async () => {
  const { t, connect, read, asUser } = await setup();
  expect((await t.fetch("/widget/limits")).status).toBe(401);
  expect((await read("errado")).status).toBe(401);
  const token = await connect();
  gatekey.set(asUser.sub, { permissions: ["tucano:read"], suspended: true });
  expect((await read(token)).status).toBe(403);
  gatekey.set(asUser.sub, { permissions: ["tucano:read"] });
  const [device] = await asUser.query(api.widget.list);
  await asUser.mutation(api.widget.disconnect, { id: device.id });
  expect((await read(token)).status).toBe(401);
});

test("outra pessoa não vê nem desconecta; sem login não autoriza", async () => {
  const { t, connect, asUser } = await setup();
  await connect();
  const [device] = await asUser.query(api.widget.list);
  const otherId = await t.run((c) => c.db.insert("users", { email: "o@test.dev" }));
  const other = await asGateKeyUser(t, otherId);
  expect(await other.query(api.widget.list)).toEqual([]);
  await expect(other.mutation(api.widget.disconnect, { id: device.id })).rejects.toThrow("não encontrado");
  await expect(t.mutation(api.widget.authorize, { challenge: await sha256(VERIFIER) })).rejects.toThrow();
  await expect(asUser.mutation(api.widget.authorize, { challenge: "curto" })).rejects.toThrow("inválido");
});

test("MCP lista e desconecta", async () => {
  const { connect, mcp } = await setup();
  await connect();
  const { widgets } = (await mcp("list_widgets")).data;
  expect(widgets).toMatchObject([{ name: "Galaxy" }]);
  await mcp("disconnect_widget", { widget: widgets[0].id });
  expect((await mcp("list_widgets")).data.widgets).toEqual([]);
  expect((await mcp("disconnect_widget", { widget: "nada" })).isError).toBe(true);
});
