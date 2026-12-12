// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { awardXp } from "../../convex/patrimonio/core";
import { asGateKeyUser } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "h@test.dev" }));
  return { t, userId, as: await asGateKeyUser(t, userId) };
}

describe("herói", () => {
  test("sem progresso: nível 1 e nada recente", async () => {
    const { as } = await setup();
    expect(await as.query(api.patrimonio.hero.getHero, {})).toEqual({
      xp: 0, level: 1, levelStartXp: 0, nextLevelXp: 100, xpIntoLevel: 0, xpForNextLevel: 100,
      recentEvents: [], seasonEncountersWon: 0,
    });
  });

  test("nível pela curva e eventos mais recentes primeiro, no máximo 10", async () => {
    const { t, userId, as } = await setup();
    await t.run(async (c) => {
      for (let i = 0; i < 12; i++) await awardXp(c, userId, "wish_registered", `w${i}`);
      await awardXp(c, userId, "reserve_completed", "r");
    });
    const h = await as.query(api.patrimonio.hero.getHero, {});
    expect(h).toMatchObject({ xp: 210, level: 2, levelStartXp: 100, nextLevelXp: 300, xpIntoLevel: 110 });
    expect(h.recentEvents).toHaveLength(10);
    expect(h.recentEvents[0]).toMatchObject({ action: "reserve_completed", xp: 150 });
  });

  test("encontros vencidos contam só na temporada ativa", async () => {
    const { t, userId, as } = await setup();
    const now = Date.now();
    await t.run(async (c) => {
      await c.db.insert("seasons", {
        userId, number: 1, title: "T", boss: "B", status: "active", startsAt: now - 1000,
        endsAt: now + 1000000, chapters: [], items: [], chronicle: [], createdAt: 1,
      });
      const wish = (status, resolvedAt) =>
        c.db.insert("wishes", { userId, name: "x", amountCents: 1, trigger: "tedio", tier: "small", status, releaseAt: 1, resolvedAt, createdAt: 1 });
      await wish("given_up", now - 10);
      await wish("scroll", now - 10);
      await wish("bought", now - 10);
      await wish("given_up", now - 5000);
    });
    expect((await as.query(api.patrimonio.hero.getHero, {})).seasonEncountersWon).toBe(2);
  });
});
