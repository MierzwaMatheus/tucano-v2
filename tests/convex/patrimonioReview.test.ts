// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { weekStartFor } from "../../convex/lib/patrimonio";
import { openChestFor, DECORATIONS } from "../../convex/patrimonio/chest";
import { asGateKeyUser } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const DAY = 24 * 60 * 60 * 1000;

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "r@test.dev" }));
  return { t, userId, as: await asGateKeyUser(t, userId) };
}

function seq(...values) {
  let i = 0;
  return () => values[i++ % values.length];
}

async function suggested(t, userId) {
  return t.run(async (c) => {
    const potId = await c.db.insert("savingsPots", {
      userId, name: "Reserva", kind: "emergency", status: "active", targetCents: 100000,
      balanceCents: 0, builtMaxCents: 0, createdAt: 1, updatedAt: 1,
    });
    return c.db.insert("potMovements", { userId, potId, type: "deposit", amountCents: 5000, status: "suggested", source: "wish", createdAt: 1 });
  });
}

async function walkToChest(as) {
  await as.mutation(api.patrimonio.review.completeReviewStep, { step: "balances" });
  const r = await as.mutation(api.patrimonio.review.completeReviewStep, { step: "bestiary" });
  return r.id;
}

describe("revisão da semana", () => {
  test("antes de começar: not_started e transferências pendentes visíveis", async () => {
    const { t, userId, as } = await setup();
    await suggested(t, userId);
    const r = await as.query(api.patrimonio.review.getWeeklyReview, {});
    expect(r).toMatchObject({ id: null, status: "not_started", weekStart: weekStartFor(Date.now()) });
    expect(r.pendingTransfers).toHaveLength(1);
    expect(r.steps.transfersConfirmed).toBe(false);
  });

  test("passos em ordem fixa; transferências contam sozinhas sem pendência", async () => {
    const { t, userId, as } = await setup();
    await expect(as.mutation(api.patrimonio.review.completeReviewStep, { step: "bestiary" })).rejects.toThrow(/saldos/);
    const r = await as.mutation(api.patrimonio.review.completeReviewStep, { step: "balances" });
    expect(r).toMatchObject({ status: "open", steps: { transfersConfirmed: true, balancesUpdated: true, bestiarySeen: false } });
    const reviews = await t.run((c) => c.db.query("weeklyReviews").collect());
    expect(reviews).toHaveLength(1);
    expect(reviews[0].transfersConfirmedAt).toBeDefined();
  });

  test("com pendência, precisa marcar 'revisei' antes dos saldos", async () => {
    const { t, userId, as } = await setup();
    await suggested(t, userId);
    await expect(as.mutation(api.patrimonio.review.completeReviewStep, { step: "balances" })).rejects.toThrow(/transferências/);
    await as.mutation(api.patrimonio.review.completeReviewStep, { step: "transfers" });
    const r = await as.mutation(api.patrimonio.review.completeReviewStep, { step: "balances" });
    expect(r.steps.balancesUpdated).toBe(true);
  });

  test("baú só no passo 4, uma vez, e conclui a revisão com XP", async () => {
    const { t, userId, as } = await setup();
    await as.mutation(api.patrimonio.review.completeReviewStep, { step: "balances" });
    const early = await as.query(api.patrimonio.review.getWeeklyReview, {});
    await expect(as.mutation(api.patrimonio.chest.openChest, { reviewId: early.id })).rejects.toThrow(/bestiário/);
    const id = (await as.mutation(api.patrimonio.review.completeReviewStep, { step: "bestiary" })).id;
    const res = await as.mutation(api.patrimonio.chest.openChest, { reviewId: id });
    expect(res.reviewDone).toBe(true);
    expect(res.reward.kind).toBe("decoration");
    await expect(as.mutation(api.patrimonio.chest.openChest, { reviewId: id })).rejects.toThrow(/já foi aberto/);
    const r = await as.query(api.patrimonio.review.getWeeklyReview, {});
    expect(r).toMatchObject({ status: "done", steps: { chestOpened: true } });
    expect(r.reward.id).toBe(res.reward.id);
    const events = await t.run((c) => c.db.query("xpEvents").collect());
    expect(events.map((e) => [e.action, e.refId]).sort()).toEqual([
      ["chest_opened", `chest:${id}`],
      ["review_done", `review:${weekStartFor(Date.now())}`],
    ]);
  });

  test("baú de semana passada não aberto continua disponível", async () => {
    const { t, userId, as } = await setup();
    const oldWeek = weekStartFor(Date.now() - 7 * DAY);
    const oldId = await t.run((c) =>
      c.db.insert("weeklyReviews", {
        userId, weekStart: oldWeek, status: "open", transfersConfirmedAt: 1, balancesUpdatedAt: 1, bestiarySeenAt: 1, createdAt: 1,
      }),
    );
    const r = await as.query(api.patrimonio.review.getWeeklyReview, {});
    expect(r.status).toBe("not_started");
    expect(r.pendingChests).toEqual([{ reviewId: oldId, weekStart: oldWeek }]);
    const res = await as.mutation(api.patrimonio.chest.openChest, { reviewId: oldId });
    expect(res.reviewDone).toBe(true);
    expect((await as.query(api.patrimonio.review.getWeeklyReview, {})).pendingChests).toEqual([]);
  });

  test("outra pessoa não abre o baú", async () => {
    const { t, as } = await setup();
    const id = await walkToChest(as);
    const other = await t.run((c) => c.db.insert("users", { email: "x@test.dev" }));
    const asOther = await asGateKeyUser(t, other);
    await expect(asOther.mutation(api.patrimonio.chest.openChest, { reviewId: id })).rejects.toThrow(/não encontrada/);
  });
});

describe("sorteio do baú", () => {
  async function readyReview(t, userId, extra = {}) {
    return t.run((c) =>
      c.db.insert("weeklyReviews", {
        userId, weekStart: weekStartFor(Date.now()), status: "open",
        transfersConfirmedAt: 1, balancesUpdatedAt: 1, bestiarySeenAt: 1, createdAt: 1, ...extra,
      }),
    );
  }

  async function settings(t, userId, funBudgetCents, scrollMaxCents) {
    await t.run((c) => c.db.insert("patrimonioSettings", { userId, funBudgetCents, scrollMaxCents, reserveMonths: 6, updatedAt: 1 }));
  }

  test("pergaminho quando há verba e a sorte cai abaixo de 15%", async () => {
    const { t, userId } = await setup();
    await settings(t, userId, 30000, 10000);
    const id = await readyReview(t, userId);
    const res = await t.run((c) => openChestFor(c, userId, id, Date.now(), seq(0.1, 0)));
    expect(res.reward).toMatchObject({ kind: "scroll", maxCents: 10000, usedAt: null });
  });

  test("sem verba restante no mês não sai pergaminho", async () => {
    const { t, userId } = await setup();
    await settings(t, userId, 15000, 10000);
    await t.run((c) => c.db.insert("rewards", { userId, kind: "scroll", name: "P", maxCents: 10000, createdAt: Date.now() }));
    const id = await readyReview(t, userId);
    const res = await t.run((c) => openChestFor(c, userId, id, Date.now(), seq(0.01, 0)));
    expect(res.reward.kind).toBe("decoration");
  });

  test("sem teto definido nunca sai pergaminho", async () => {
    const { t, userId } = await setup();
    const id = await readyReview(t, userId);
    const res = await t.run((c) => openChestFor(c, userId, id, Date.now(), seq(0)));
    expect(res.reward.kind).toBe("decoration");
    expect(DECORATIONS).toContain(res.reward.name);
  });

  test("com temporada: itens não obtidos e o próximo capítulo, na ordem", async () => {
    const { t, userId } = await setup();
    const seasonId = await t.run((c) =>
      c.db.insert("seasons", {
        userId, number: 1, title: "T", boss: "B", status: "active", startsAt: Date.now() - DAY, endsAt: Date.now() + 80 * DAY,
        chapters: [{ title: "Cap 1", text: "a", unlockedAt: 5 }, { title: "Cap 2", text: "b" }, { title: "Cap 3", text: "c" }],
        items: [{ name: "Escudo" }, { name: "Lanterna", description: "Luz" }], chronicle: [], createdAt: 1,
      }),
    );
    await t.run((c) => c.db.insert("rewards", { userId, kind: "item", name: "Escudo", seasonId, createdAt: 1 }));
    const id = await readyReview(t, userId);
    const res = await t.run((c) => openChestFor(c, userId, id, 777, seq(0)));
    expect(res.reward).toMatchObject({ kind: "item", name: "Lanterna", description: "Luz" });
    const id2 = await t.run((c) => c.db.insert("weeklyReviews", { userId, weekStart: "2020-01-05", status: "open", transfersConfirmedAt: 1, balancesUpdatedAt: 1, bestiarySeenAt: 1, createdAt: 1 }));
    const res2 = await t.run((c) => openChestFor(c, userId, id2, 888, seq(0)));
    expect(res2.reward).toMatchObject({ kind: "chapter", name: "Cap 2" });
    const season = await t.run((c) => c.db.get(seasonId));
    expect(season.chapters.map((ch) => ch.unlockedAt)).toEqual([5, 888, undefined]);
    const rw = await t.run((c) => c.db.get(res2.reward.id));
    expect(rw.seasonId).toBe(seasonId);
  });

  test("inventário separa pergaminhos disponíveis e mostra a verba restante", async () => {
    const { t, userId, as } = await setup();
    await settings(t, userId, 30000, 10000);
    await t.run(async (c) => {
      await c.db.insert("rewards", { userId, kind: "scroll", name: "P1", maxCents: 10000, createdAt: Date.now() });
      await c.db.insert("rewards", { userId, kind: "scroll", name: "P2", maxCents: 10000, usedAt: 2, createdAt: Date.now() - 400 * DAY });
      await c.db.insert("rewards", { userId, kind: "decoration", name: "Bandeira", createdAt: 3 });
    });
    const r = await as.query(api.patrimonio.chest.listRewards, {});
    expect(r.inventory.map((x) => x.name)).toEqual(["Bandeira"]);
    expect(r.scrolls.map((x) => x.name)).toEqual(["P1"]);
    expect(r.funBudgetLeftCents).toBe(20000);
  });
});
