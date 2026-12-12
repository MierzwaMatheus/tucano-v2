// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import mcpTest from "@convex-dev/mcp/test";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { ALL, asGateKeyUser, installFakeGateKey } from "./gatekeyFake";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { describeFortress } from "../../convex/patrimonio/fortress";

const modules = import.meta.glob("../../convex/**/*.ts");

beforeEach(() => installFakeGateKey());

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "f@test.dev" }));
  return { t, userId };
}

async function pot(t, userId, fields) {
  return t.run((c) =>
    c.db.insert("savingsPots", {
      userId,
      name: "Reserva",
      kind: "emergency",
      status: "active",
      targetCents: 900000,
      balanceCents: 0,
      builtMaxCents: 0,
      createdAt: 1,
      updatedAt: 1,
      ...fields,
    }),
  );
}

describe("getFortress", () => {
  test("sem potes devolve a planta vazia", async () => {
    const { t, userId } = await setup();
    const as = await asGateKeyUser(t, userId);
    const view = await as.query(api.patrimonio.fortress.getFortress, {});
    expect(view).toEqual({
      reserve: { potId: null, balanceCents: 0, targetCents: 0, reserveMonths: 6, builtPct: 0, currentPct: 0 },
      goals: [],
      vaultCents: 0,
      decorations: [],
    });
  });

  test("meses da reserva vêm dos ajustes", async () => {
    const { t, userId } = await setup();
    await t.run((c) =>
      c.db.insert("patrimonioSettings", { userId, funBudgetCents: 0, scrollMaxCents: 0, reserveMonths: 4, updatedAt: 1 }),
    );
    const as = await asGateKeyUser(t, userId);
    const view = await as.query(api.patrimonio.fortress.getFortress, {});
    expect(view.reserve.reserveMonths).toBe(4);
  });

  test("construído vem do máximo alcançado e o atual do saldo", async () => {
    const { t, userId } = await setup();
    const reserveId = await pot(t, userId, { balanceCents: 342000, builtMaxCents: 540000 });
    const as = await asGateKeyUser(t, userId);
    const view = await as.query(api.patrimonio.fortress.getFortress, {});
    expect(view.reserve).toEqual({
      potId: reserveId,
      balanceCents: 342000,
      targetCents: 900000,
      reserveMonths: 6,
      builtPct: 60,
      currentPct: 38,
    });
    expect(view.vaultCents).toBe(342000);
  });

  test("metas concluídas, ativa e na fila em ordem, sem as arquivadas", async () => {
    const { t, userId } = await setup();
    await pot(t, userId, { balanceCents: 900000, builtMaxCents: 900000 });
    const queued = await pot(t, userId, { name: "Viagem", kind: "goal", status: "queued", targetCents: 500000, createdAt: 5 });
    const active = await pot(t, userId, { name: "PC novo", kind: "goal", status: "active", targetCents: 600000, balanceCents: 150000, builtMaxCents: 150000, createdAt: 4 });
    const done = await pot(t, userId, { name: "Bicicleta", kind: "goal", status: "completed", targetCents: 200000, balanceCents: 0, builtMaxCents: 200000, completedAt: 3, createdAt: 2 });
    await pot(t, userId, { name: "Velha", kind: "goal", status: "archived", targetCents: 100 });
    const as = await asGateKeyUser(t, userId);
    const view = await as.query(api.patrimonio.fortress.getFortress, {});
    expect(view.goals.map((g) => g.potId)).toEqual([done, active, queued]);
    expect(view.goals[0]).toMatchObject({ name: "Bicicleta", status: "completed", builtPct: 100, currentPct: 0 });
    expect(view.goals[1]).toMatchObject({ name: "PC novo", status: "active", builtPct: 25, currentPct: 25 });
    expect(view.goals[2]).toMatchObject({ status: "queued", builtPct: 0, currentPct: 0 });
    expect(view.vaultCents).toBe(1050000);
  });

  test("decorações obtidas entram só pelo nome", async () => {
    const { t, userId } = await setup();
    await t.run(async (c) => {
      await c.db.insert("rewards", { userId, kind: "decoration", name: "Bandeira", createdAt: 1 });
      await c.db.insert("rewards", { userId, kind: "item", name: "Espada", createdAt: 2 });
    });
    const as = await asGateKeyUser(t, userId);
    const view = await as.query(api.patrimonio.fortress.getFortress, {});
    expect(view.decorations).toEqual(["Bandeira"]);
  });

  test("não enxerga os potes de outra pessoa", async () => {
    const { t, userId } = await setup();
    const other = await t.run((c) => c.db.insert("users", { email: "o@test.dev" }));
    await pot(t, other, { balanceCents: 1000, builtMaxCents: 1000 });
    const as = await asGateKeyUser(t, userId);
    const view = await as.query(api.patrimonio.fortress.getFortress, {});
    expect(view.reserve.potId).toBeNull();
  });
});

describe("describeFortress", () => {
  const base = {
    reserve: { potId: "r", balanceCents: 342000, targetCents: 900000, builtPct: 38, currentPct: 38 },
    goals: [{ potId: "g", name: "PC novo", status: "queued", balanceCents: 0, targetCents: 600000, builtPct: 0, currentPct: 0 }],
    vaultCents: 342000,
    decorations: [],
  };

  test("descreve muralhas, torre em planta e cofre", () => {
    expect(describeFortress(base)).toBe(
      "Muralhas 38% (R$ 3.420 de R$ 9.000), torre PC novo em planta, cofre R$ 3.420.",
    );
  });

  test("avisa quando o cofre está abaixo do construído", () => {
    const text = describeFortress({
      ...base,
      reserve: { ...base.reserve, builtPct: 60, currentPct: 38 },
    });
    expect(text).toContain("Muralhas 60% construídas, cofre em 38% (R$ 3.420 de R$ 9.000)");
  });

  test("torres concluída e em obra e decorações", () => {
    const text = describeFortress({
      ...base,
      goals: [
        { ...base.goals[0], name: "Bicicleta", status: "completed", builtPct: 100, currentPct: 100 },
        { ...base.goals[0], name: "PC novo", status: "active", balanceCents: 150050, builtPct: 25, currentPct: 25 },
      ],
      decorations: ["Bandeira"],
    });
    expect(text).toContain("torre Bicicleta concluída");
    expect(text).toContain("torre PC novo em obra 25% (R$ 1.500,50 de R$ 6.000)");
    expect(text).toContain("Decorações: Bandeira.");
  });

  test("sem reserva convida a lançar a pedra fundamental", () => {
    const text = describeFortress({
      reserve: { potId: null, balanceCents: 0, targetCents: 0, builtPct: 0, currentPct: 0 },
      goals: [],
      vaultCents: 0,
      decorations: [],
    });
    expect(text).toBe(
      "Fortaleza em planta: crie a reserva de emergência para lançar a pedra fundamental.",
    );
  });
});

describe("tool get_fortress", () => {
  beforeAll(() => {
    process.env.CONVEX_SITE_URL = "https://example.convex.site";
    process.env.MCP_CONSENT_URL = "https://example.com/mcp/consent";
  });
  afterAll(() => {
    delete process.env.CONVEX_SITE_URL;
    delete process.env.MCP_CONSENT_URL;
  });

  test("descreve o estado da fortaleza em texto", async () => {
    const { t, userId } = await setup();
    mcpTest.register(t);
    await pot(t, userId, { balanceCents: 342000, builtMaxCents: 342000 });
    await pot(t, userId, { name: "PC novo", kind: "goal", status: "queued", targetCents: 600000 });
    await asGateKeyUser(t, userId, ALL);
    const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, { userId, name: "test" });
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
        params: { name: "get_fortress", arguments: {} },
      }),
    });
    const body = await res.json();
    expect(body.result.isError).toBeFalsy();
    expect(body.result.content[0].text).toBe(
      "Muralhas 38% (R$ 3.420 de R$ 9.000), torre PC novo em planta, cofre R$ 3.420.",
    );
  });
});
