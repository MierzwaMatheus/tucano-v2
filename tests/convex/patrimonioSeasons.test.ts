// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { asGateKeyUser } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "t@test.dev" }));
  return { t, userId, as: await asGateKeyUser(t, userId) };
}

const base = {
  action: "create",
  title: "O Inverno da Fatura",
  boss: "O Dragão do Rotativo",
  chapters: [
    { title: "A muralha", text: "A primeira pedra." },
    { title: "O portão", text: "A porta se fecha." },
  ],
  items: [{ name: "Escudo de bronze", description: "Bloqueia um impulso." }, { name: "Lanterna" }],
};

describe("temporadas", () => {
  test("cria com fim em 3 meses e devolve a ativa", async () => {
    const { as } = await setup();
    const startsAt = Date.UTC(2026, 0, 15, 12);
    const s = await as.mutation(api.patrimonio.seasons.manageSeason, { ...base, startsAt });
    expect(s).toMatchObject({ number: 1, status: "active", startsAt, endsAt: Date.UTC(2026, 3, 15, 12) });
    expect(s.chapters[0]).toMatchObject({ title: "A muralha", unlockedAt: null });
    expect(s.items[1]).toEqual({ name: "Lanterna", description: null });
    const active = await as.query(api.patrimonio.seasons.getActiveSeason, {});
    expect(active.id).toBe(s.id);
  });

  test("não abre duas temporadas ao mesmo tempo nem sem título ou chefe", async () => {
    const { as } = await setup();
    await as.mutation(api.patrimonio.seasons.manageSeason, base);
    await expect(as.mutation(api.patrimonio.seasons.manageSeason, base)).rejects.toThrow(/ativa/);
    await as.mutation(api.patrimonio.seasons.manageSeason, { action: "finish" });
    await expect(as.mutation(api.patrimonio.seasons.manageSeason, { ...base, title: " " })).rejects.toThrow(/título/);
    await expect(as.mutation(api.patrimonio.seasons.manageSeason, { ...base, boss: "" })).rejects.toThrow(/chefe/);
  });

  test("atualiza mantendo o desbloqueio dos capítulos", async () => {
    const { t, as } = await setup();
    const s = await as.mutation(api.patrimonio.seasons.manageSeason, base);
    await t.run(async (c) => {
      const doc = await c.db.get(s.id);
      await c.db.patch(s.id, { chapters: doc.chapters.map((ch, i) => (i === 0 ? { ...ch, unlockedAt: 5 } : ch)) });
    });
    const u = await as.mutation(api.patrimonio.seasons.manageSeason, {
      action: "update",
      boss: "A Hidra do Parcelado",
      chapters: [{ title: "A muralha nova", text: "x" }, { title: "O portão", text: "y" }, { title: "A torre", text: "z" }],
    });
    expect(u.boss).toBe("A Hidra do Parcelado");
    expect(u.chapters.map((c) => c.unlockedAt)).toEqual([5, null, null]);
    expect(u.title).toBe(base.title);
  });

  test("encerrar gera a crônica com guardado, encontros, gatilho e nível", async () => {
    const { t, userId, as } = await setup();
    const startsAt = Date.now() - 10 * DAY;
    const s = await as.mutation(api.patrimonio.seasons.manageSeason, { ...base, startsAt });
    await t.run(async (c) => {
      const potId = await c.db.insert("savingsPots", {
        userId, name: "Reserva", kind: "emergency", status: "active", targetCents: 1, balanceCents: 0,
        builtMaxCents: 0, createdAt: 1, updatedAt: 1,
      });
      const mv = (amountCents, status, confirmedAt, type = "deposit") =>
        c.db.insert("potMovements", { userId, potId, type, amountCents, status, source: "manual", confirmedAt, createdAt: 1 });
      await mv(12000, "confirmed", startsAt + DAY);
      await mv(3050, "confirmed", startsAt + 2 * DAY);
      await mv(99999, "confirmed", startsAt - DAY);
      await mv(5000, "suggested", undefined);
      await mv(1000, "confirmed", startsAt + DAY, "withdrawal");
      const wish = (trigger, status, resolvedAt) =>
        c.db.insert("wishes", { userId, name: "x", amountCents: 100, trigger, tier: "small", status, releaseAt: 1, resolvedAt, createdAt: startsAt + DAY });
      await wish("tedio", "given_up", startsAt + DAY);
      await wish("tedio", "scroll", startsAt + DAY);
      await wish("tedio", "bought", startsAt + DAY);
      await wish("estresse", "given_up", startsAt + DAY);
      await c.db.insert("heroProgress", { userId, xp: 350, level: 3, updatedAt: 1 });
    });
    const f = await as.mutation(api.patrimonio.seasons.manageSeason, { action: "finish" });
    expect(f.status).toBe("finished");
    expect(f.chronicle).toHaveLength(1);
    const text = f.chronicle[0].text;
    expect(text).toContain("R$ 150,50");
    expect(text).toContain("3 encontros vencidos");
    expect(text).toContain("tédio");
    expect(text).toContain("nível 3");
    expect(text).toContain("O Dragão do Rotativo");
    expect(await as.query(api.patrimonio.seasons.getActiveSeason, {})).toBeNull();
    const chronicle = await as.query(api.patrimonio.seasons.getChronicle, {});
    expect(chronicle.map((x) => x.id)).toEqual([s.id]);
  });

  test("cron encerra só as vencidas", async () => {
    const { t, as } = await setup();
    const startsAt = Date.UTC(2026, 0, 1);
    await as.mutation(api.patrimonio.seasons.manageSeason, { ...base, startsAt });
    const r1 = await t.mutation(internal.patrimonio.seasons.finishExpiredSeasons, { nowMs: Date.UTC(2026, 2, 1) });
    expect(r1.finished).toBe(0);
    const r2 = await t.mutation(internal.patrimonio.seasons.finishExpiredSeasons, { nowMs: Date.UTC(2026, 3, 2) });
    expect(r2.finished).toBe(1);
    expect(await as.query(api.patrimonio.seasons.getActiveSeason, {})).toBeNull();
  });

  test("outro usuário não vê nem encerra", async () => {
    const { t, as } = await setup();
    await as.mutation(api.patrimonio.seasons.manageSeason, base);
    const other = await t.run((c) => c.db.insert("users", { email: "o@test.dev" }));
    const asOther = await asGateKeyUser(t, other);
    expect(await asOther.query(api.patrimonio.seasons.getActiveSeason, {})).toBeNull();
    await expect(asOther.mutation(api.patrimonio.seasons.manageSeason, { action: "finish" })).rejects.toThrow(/temporada ativa/);
  });
});
