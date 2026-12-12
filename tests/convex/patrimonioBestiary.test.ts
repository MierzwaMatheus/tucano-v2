// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { creatureName } from "../../convex/patrimonio/bestiary";
import { asGateKeyUser } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "b@test.dev" }));
  return { t, userId, as: await asGateKeyUser(t, userId) };
}

function atLocalHour(daysAgo, hour) {
  const now = Date.now();
  const d = new Date(now - daysAgo * DAY);
  const utc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour + 3);
  return utc > now ? utc - DAY : utc;
}

describe("nomes das criaturas", () => {
  test("nome fixo por gatilho, tédio com a hora", () => {
    expect(creatureName("tedio", 23)).toBe("O Tédio das 23h");
    expect(creatureName("tedio", 1)).toBe("O Tédio da 1h");
    expect(creatureName("tedio", null)).toBe("O Tédio sem hora");
    expect(creatureName("estresse", 9)).toBe("A Sombra do Estresse");
    expect(creatureName("anuncio", 9)).toBe("O Arauto das Ofertas");
    expect(creatureName("outro", 9)).toBe("Criatura sem nome");
  });
});

describe("bestiário", () => {
  test("vazio: as quatro criaturas zeradas, sem vilão", async () => {
    const { as } = await setup();
    const b = await as.query(api.patrimonio.bestiary.getBestiary, {});
    expect(b.entries.map((e) => e.trigger)).toEqual(["tedio", "estresse", "anuncio", "outro"]);
    expect(b.entries.every((e) => e.total === 0)).toBe(true);
    expect(b.villain).toBeNull();
    expect(b.scope).toBe("all");
  });

  test("conta semana e temporada, segurou vs comprou, hora mais comum e vilão", async () => {
    const { t, userId, as } = await setup();
    await t.run(async (c) => {
      await c.db.insert("seasons", {
        userId, number: 1, title: "T", boss: "B", status: "active", startsAt: Date.now() - 30 * DAY,
        endsAt: Date.now() + 60 * DAY, chapters: [], items: [], chronicle: [], createdAt: 1,
      });
      const wish = (trigger, status, createdAt, transferredCents = undefined) =>
        c.db.insert("wishes", { userId, name: "x", amountCents: 5000, trigger, tier: "small", status, releaseAt: 1, createdAt, transferredCents });
      await wish("tedio", "given_up", atLocalHour(1, 23), 5000);
      await wish("tedio", "scroll", atLocalHour(2, 23));
      await wish("tedio", "bought", atLocalHour(3, 14));
      await wish("tedio", "given_up", atLocalHour(20, 14), 2000);
      await wish("estresse", "bought", atLocalHour(2, 10));
      await wish("anuncio", "waiting", atLocalHour(20, 10));
      await wish("outro", "given_up", atLocalHour(60, 10));
    });
    const b = await as.query(api.patrimonio.bestiary.getBestiary, {});
    expect(b.scope).toBe("season");
    const week = Object.fromEntries(b.weekEntries.map((e) => [e.trigger, e]));
    expect(week.tedio).toMatchObject({ total: 3, heldCount: 2, givenUpCount: 1, boughtCount: 1, savedCents: 5000, commonHour: 23, creature: "O Tédio das 23h" });
    expect(week.estresse).toMatchObject({ total: 1, boughtCount: 1, creature: "A Sombra do Estresse" });
    expect(week.anuncio.total).toBe(0);
    const season = Object.fromEntries(b.entries.map((e) => [e.trigger, e]));
    expect(season.tedio).toMatchObject({ total: 4, heldCount: 3, savedCents: 7000 });
    expect(season.anuncio.total).toBe(1);
    expect(season.outro.total).toBe(0);
    expect(b.villain).toMatchObject({ trigger: "tedio", creature: "O Tédio das 23h", total: 3 });
  });
});
