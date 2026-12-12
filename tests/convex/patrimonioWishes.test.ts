// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { beforeEach, describe, expect, test } from "vitest";
import { asGateKeyUser, installFakeGateKey } from "./gatekeyFake";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";

const modules = import.meta.glob("../../convex/**/*.ts");
const HOUR = 60 * 60 * 1000;
const FAR = Date.now() + 30 * 24 * HOUR;

beforeEach(() => installFakeGateKey());

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: `${Math.random()}@a.com` }));
  const as = await asGateKeyUser(t, userId);
  return { t, userId, as };
}

async function pot(t, userId, extra = {}) {
  return t.run((c) =>
    c.db.insert("savingsPots", {
      userId, name: "Reserva", kind: "emergency", status: "active",
      targetCents: 100000, balanceCents: 0, builtMaxCents: 0, createdAt: 1, updatedAt: 1,
      ...extra,
    }),
  );
}

async function dueWish(t, as, amountCents = 8000, name = "Fone") {
  const { id } = await as.mutation(api.patrimonio.wishes.addWish, {
    name, amountCents, trigger: "tedio",
  });
  await t.mutation(internal.patrimonio.wishes.markDueWishes, { nowMs: FAR });
  return id;
}

describe("addWish", () => {
  test("calcula faixa, prazo e dá xp de registro", async () => {
    const { t, userId, as } = await setup();
    const before = Date.now();
    const r = await as.mutation(api.patrimonio.wishes.addWish, {
      name: "Jogo", amountCents: 25000, trigger: "anuncio", triggerNote: "vi no insta https://x.y",
    });
    const wish = await t.run((c) => c.db.get(r.id));
    expect(wish).toMatchObject({ tier: "medium", status: "waiting", triggerNote: "vi no insta https://x.y", userId });
    expect(wish.releaseAt - wish.createdAt).toBe(72 * HOUR);
    expect(wish.createdAt).toBeGreaterThanOrEqual(before);
    const xp = await t.run((c) => c.db.query("xpEvents").collect());
    expect(xp).toMatchObject([{ action: "wish_registered", refId: `wish:${r.id}:registered` }]);
  });

  test("recusa valor zero e nome vazio", async () => {
    const { as } = await setup();
    await expect(as.mutation(api.patrimonio.wishes.addWish, { name: "X", amountCents: 0, trigger: "outro" })).rejects.toThrow();
    await expect(as.mutation(api.patrimonio.wishes.addWish, { name: "  ", amountCents: 100, trigger: "outro" })).rejects.toThrow();
  });
});

describe("listWishes", () => {
  test("separa aguardando, vencidas e resolvidas com valores de transferência", async () => {
    const { t, as } = await setup();
    const due = await dueWish(t, as, 9999, "Tênis");
    await as.mutation(api.patrimonio.wishes.addWish, { name: "Livro", amountCents: 50000, trigger: "estresse" });
    await as.mutation(api.patrimonio.wishes.addWish, { name: "Camiseta", amountCents: 4000, trigger: "outro" });
    const r = await as.query(api.patrimonio.wishes.listWishes, {});
    expect(r.due.map((w) => w.id)).toEqual([due]);
    expect(r.due[0]).toMatchObject({ suggestedTransferCents: 9999, minTransferCents: 1000, remainingMs: 0 });
    expect(r.waiting.map((w) => w.name)).toEqual(["Camiseta", "Livro"]);
    expect(r.waiting[0].remainingMs).toBeGreaterThan(0);
    expect(r.resolved).toEqual([]);
  });

  test("só mostra as do próprio usuário", async () => {
    const a = await setup();
    await a.as.mutation(api.patrimonio.wishes.addWish, { name: "A", amountCents: 100, trigger: "outro" });
    const other = await asGateKeyUser(a.t, await a.t.run((c) => c.db.insert("users", { email: "b@b.com" })));
    const r = await other.query(api.patrimonio.wishes.listWishes, {});
    expect(r.waiting).toEqual([]);
  });
});

describe("decideWish", () => {
  test("só decide vontade vencida", async () => {
    const { as } = await setup();
    const { id } = await as.mutation(api.patrimonio.wishes.addWish, { name: "X", amountCents: 100, trigger: "outro" });
    await expect(as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "buy" })).rejects.toThrow(/sala de espera/);
  });

  test("ainda quero lança a despesa paga, à vista, sem xp", async () => {
    const { t, userId, as } = await setup();
    const id = await dueWish(t, as, 8000, "Fone");
    const r = await as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "buy" });
    expect(r.wishName).toBe("Fone");
    const wish = await t.run((c) => c.db.get(id));
    expect(wish.status).toBe("bought");
    const tx = await t.run((c) => c.db.get(wish.transactionId));
    expect(tx).toMatchObject({ userId, type: "expense", name: "Fone", amountCents: 8000, status: "paid", isCredit: false, isRecurring: false });
    expect(tx.categoryId).toBeUndefined();
    const xp = await t.run((c) => c.db.query("xpEvents").collect());
    expect(xp.map((e) => e.action)).toEqual(["wish_registered"]);
  });

  test("desisti sugere o valor inteiro no pote da vez e dá xp", async () => {
    const { t, as, userId } = await setup();
    const potId = await pot(t, userId);
    const id = await dueWish(t, as, 8000);
    const r = await as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "give_up" });
    expect(r).toMatchObject({ suggestedCents: 8000, minCents: 800, potName: "Reserva" });
    const mv = await t.run((c) => c.db.get(r.movementId));
    expect(mv).toMatchObject({ potId, type: "deposit", status: "suggested", source: "wish", wishId: id, amountCents: 8000 });
    expect((await t.run((c) => c.db.get(id))).status).toBe("given_up");
    const xp = await t.run((c) => c.db.query("xpEvents").collect());
    expect(xp.map((e) => e.refId)).toContain(`wish:${id}:held`);
  });

  test("desisti sem pote avisa para criar a reserva e não cria movimento", async () => {
    const { t, as } = await setup();
    const id = await dueWish(t, as);
    const r = await as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "give_up" });
    expect(r.movementId).toBeUndefined();
    expect(r.warning).toMatch(/reserva/);
    expect((await t.run((c) => c.db.get(id))).status).toBe("given_up");
    expect(await t.run((c) => c.db.query("potMovements").collect())).toEqual([]);
  });

  test("pergaminho libera na hora, consome o prêmio e lança a despesa", async () => {
    const { t, userId, as } = await setup();
    const scroll = await t.run((c) => c.db.insert("rewards", { userId, kind: "scroll", name: "Pergaminho", maxCents: 10000, createdAt: 1 }));
    const { id } = await as.mutation(api.patrimonio.wishes.addWish, { name: "Pizza", amountCents: 9000, trigger: "tedio" });
    await as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "scroll", scrollRewardId: scroll });
    const wish = await t.run((c) => c.db.get(id));
    expect(wish).toMatchObject({ status: "scroll", rewardId: scroll });
    expect(wish.transactionId).toBeDefined();
    const reward = await t.run((c) => c.db.get(scroll));
    expect(reward.wishId).toBe(id);
    expect(reward.usedAt).toBeGreaterThan(0);
  });

  test("pergaminho usado ou menor que o valor é recusado", async () => {
    const { t, userId, as } = await setup();
    const small = await t.run((c) => c.db.insert("rewards", { userId, kind: "scroll", name: "P", maxCents: 1000, createdAt: 1 }));
    const used = await t.run((c) => c.db.insert("rewards", { userId, kind: "scroll", name: "P", maxCents: 99999, usedAt: 5, createdAt: 1 }));
    const { id } = await as.mutation(api.patrimonio.wishes.addWish, { name: "Pizza", amountCents: 9000, trigger: "tedio" });
    await expect(as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "scroll", scrollRewardId: small })).rejects.toThrow();
    await expect(as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "scroll", scrollRewardId: used })).rejects.toThrow();
  });

  test("vontade já resolvida não decide de novo", async () => {
    const { t, as } = await setup();
    const id = await dueWish(t, as);
    await as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "buy" });
    await expect(as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "give_up" })).rejects.toThrow();
  });
});

describe("transferência", () => {
  async function givenUp(amountCents = 8000) {
    const s = await setup();
    const potId = await pot(s.t, s.userId);
    const id = await dueWish(s.t, s.as, amountCents);
    const r = await s.as.mutation(api.patrimonio.wishes.decideWish, { wishId: id, decision: "give_up" });
    return { ...s, potId, wishId: id, movementId: r.movementId };
  }

  test("confirmar aplica no pote, dá xp e grava na vontade", async () => {
    const { t, as, potId, wishId, movementId } = await givenUp();
    const r = await as.mutation(api.patrimonio.wishes.confirmTransfer, { movementId, amountCents: 5000 });
    expect(r).toMatchObject({ amountCents: 5000, balanceCents: 5000 });
    expect((await t.run((c) => c.db.get(potId))).balanceCents).toBe(5000);
    expect(await t.run((c) => c.db.get(wishId))).toMatchObject({ transferredCents: 5000, potId });
    const xp = await t.run((c) => c.db.query("xpEvents").collect());
    expect(xp.map((e) => e.refId)).toContain(`transfer:${movementId}`);
  });

  test("abaixo de 10% é recusado", async () => {
    const { as, movementId } = await givenUp();
    await expect(as.mutation(api.patrimonio.wishes.confirmTransfer, { movementId, amountCents: 799 })).rejects.toThrow(/mínimo/);
  });

  test("trocar o pote antes de confirmar", async () => {
    const { t, as, userId, movementId } = await givenUp();
    const goal = await pot(t, userId, { name: "Viagem", kind: "goal" });
    await as.mutation(api.patrimonio.wishes.redirectTransfer, { movementId, potId: goal });
    await as.mutation(api.patrimonio.wishes.confirmTransfer, { movementId, amountCents: 8000 });
    expect((await t.run((c) => c.db.get(goal))).balanceCents).toBe(8000);
  });

  test("não troca para pote arquivado nem depois de confirmar", async () => {
    const { t, as, userId, movementId } = await givenUp();
    const archived = await pot(t, userId, { name: "Velho", kind: "goal", status: "archived" });
    await expect(as.mutation(api.patrimonio.wishes.redirectTransfer, { movementId, potId: archived })).rejects.toThrow();
    await as.mutation(api.patrimonio.wishes.confirmTransfer, { movementId, amountCents: 8000 });
    const goal = await pot(t, userId, { name: "Viagem", kind: "goal" });
    await expect(as.mutation(api.patrimonio.wishes.redirectTransfer, { movementId, potId: goal })).rejects.toThrow();
  });

  test("lista pendentes com nome da vontade e do pote, e os potes de destino", async () => {
    const { as, movementId } = await givenUp();
    const r = await as.query(api.patrimonio.wishes.listPendingTransfers, {});
    expect(r.transfers).toMatchObject([{ id: movementId, wishName: "Fone", potName: "Reserva", suggestedCents: 8000, minCents: 800 }]);
    expect(r.pots.map((p) => p.name)).toEqual(["Reserva"]);
  });
});

describe("internas para o Telegram", () => {
  test("markDueWishes vence as vontades no prazo e agrupa por usuário", async () => {
    const { t, userId, as } = await setup();
    await as.mutation(api.patrimonio.wishes.addWish, { name: "A", amountCents: 100, trigger: "outro" });
    await as.mutation(api.patrimonio.wishes.addWish, { name: "B", amountCents: 90000, trigger: "anuncio" });
    const r = await t.mutation(internal.patrimonio.wishes.markDueWishes, { nowMs: Date.now() + 25 * HOUR });
    expect(r).toHaveLength(1);
    expect(r[0].userId).toBe(userId);
    expect(r[0].wishes.map((w) => w.name)).toEqual(["A"]);
    expect(r[0].wishes[0]).toMatchObject({ amountCents: 100, trigger: "outro" });
    const again = await t.mutation(internal.patrimonio.wishes.markDueWishes, { nowMs: Date.now() + 25 * HOUR });
    expect(again[0].wishes.map((w) => w.name)).toEqual(["A"]);
  });

  test("decideWishForUser e confirmTransferForUser seguem a mesma regra", async () => {
    const { t, userId, as } = await setup();
    await pot(t, userId);
    const id = await dueWish(t, as, 5000, "Caneca");
    const listed = await t.query(internal.patrimonio.wishes.listDueWishesForUser, { userId });
    expect(listed.map((w) => w.id)).toEqual([id]);
    const r = await t.mutation(internal.patrimonio.wishes.decideWishForUser, { userId, wishId: id, decision: "give_up" });
    expect(r).toMatchObject({ wishName: "Caneca", suggestedCents: 5000, minCents: 500, potName: "Reserva" });
    const c = await t.mutation(internal.patrimonio.wishes.confirmTransferForUser, { userId, movementId: r.movementId, amountCents: 500 });
    expect(c.amountCents).toBe(500);
  });

  test("outro usuário não decide vontade alheia", async () => {
    const { t, as } = await setup();
    const id = await dueWish(t, as);
    const other = await t.run((c) => c.db.insert("users", { email: "z@z.com" }));
    await expect(t.mutation(internal.patrimonio.wishes.decideWishForUser, { userId: other, wishId: id, decision: "buy" })).rejects.toThrow();
  });
});
