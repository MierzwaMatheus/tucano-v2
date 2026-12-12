// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, describe } from "vitest";
import schema from "../../convex/schema";
import { awardXp, confirmPotMovement } from "../../convex/patrimonio/core";

const modules = import.meta.glob("../../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "a@a.com" }));
  return { t, userId };
}

async function pot(t, userId, balanceCents = 0, builtMaxCents = 0) {
  return t.run((c) =>
    c.db.insert("savingsPots", {
      userId, name: "Reserva", kind: "emergency", status: "active",
      targetCents: 100000, balanceCents, builtMaxCents, createdAt: 1, updatedAt: 1,
    }),
  );
}

async function movement(t, userId, potId, type, amountCents, status = "suggested") {
  return t.run((c) =>
    c.db.insert("potMovements", {
      userId, potId, type, amountCents, status, source: "manual", createdAt: 1,
    }),
  );
}

describe("awardXp", () => {
  test("soma xp e sobe de nível", async () => {
    const { t, userId } = await setup();
    const r = await t.run((c) => awardXp(c, userId, "reserve_completed", "a"));
    expect(r).toMatchObject({ awarded: 150, xp: 150, level: 2 });
    const hero = await t.run((c) => c.db.query("heroProgress").withIndex("by_user", (q) => q.eq("userId", userId)).unique());
    expect(hero).toMatchObject({ xp: 150, level: 2 });
  });

  test("mesmo refId não conta duas vezes", async () => {
    const { t, userId } = await setup();
    await t.run((c) => awardXp(c, userId, "transfer_confirmed", "m1"));
    const r = await t.run((c) => awardXp(c, userId, "transfer_confirmed", "m1"));
    expect(r).toMatchObject({ awarded: 0, xp: 25 });
    const events = await t.run((c) => c.db.query("xpEvents").collect());
    expect(events).toHaveLength(1);
  });
});

describe("confirmPotMovement", () => {
  test("depósito soma no saldo e no máximo construído", async () => {
    const { t, userId } = await setup();
    const potId = await pot(t, userId, 1000, 1000);
    const m = await movement(t, userId, potId, "deposit", 500);
    await t.run((c) => confirmPotMovement(c, userId, m, 1234));
    const p = await t.run((c) => c.db.get(potId));
    expect(p).toMatchObject({ balanceCents: 1500, builtMaxCents: 1500 });
    const mv = await t.run((c) => c.db.get(m));
    expect(mv).toMatchObject({ status: "confirmed", confirmedAt: 1234 });
  });

  test("retirada tira do saldo e mantém o construído", async () => {
    const { t, userId } = await setup();
    const potId = await pot(t, userId, 3000, 3000);
    const m = await movement(t, userId, potId, "withdrawal", 1000, "waiting");
    await t.run((c) => confirmPotMovement(c, userId, m, 5));
    const p = await t.run((c) => c.db.get(potId));
    expect(p).toMatchObject({ balanceCents: 2000, builtMaxCents: 3000 });
  });

  test("retirada maior que o saldo é recusada", async () => {
    const { t, userId } = await setup();
    const potId = await pot(t, userId, 100, 100);
    const m = await movement(t, userId, potId, "withdrawal", 500, "waiting");
    await expect(t.run((c) => confirmPotMovement(c, userId, m, 5))).rejects.toThrow();
  });

  test("movimento de outro usuário ou já confirmado é recusado", async () => {
    const { t, userId } = await setup();
    const other = await t.run((c) => c.db.insert("users", { email: "b@b.com" }));
    const potId = await pot(t, userId);
    const m = await movement(t, userId, potId, "deposit", 500, "confirmed");
    await expect(t.run((c) => confirmPotMovement(c, userId, m, 5))).rejects.toThrow();
    const m2 = await movement(t, userId, potId, "deposit", 500);
    await expect(t.run((c) => confirmPotMovement(c, other, m2, 5))).rejects.toThrow();
  });
});
