// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import {
  addDepositForUser,
  averageMonthlySpendCents,
  cancelWithdrawalForUser,
  ensureReserveForUser,
  listPotsForUser,
  managePotForUser,
  requestWithdrawalForUser,
  setActiveGoalForUser,
} from "../../convex/patrimonio/pots";
import { asGateKeyUser, installFakeGateKey } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");

const NOW = Date.UTC(2026, 11, 12, 15);

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "a@a.com" }));
  return { t, userId };
}

async function expense(t, userId, year, month, amountCents, extra = {}) {
  await t.run((c) =>
    c.db.insert("transactions", {
      userId, type: "expense", name: "x", amountCents, date: 1, status: "paid",
      isCredit: false, isRecurring: false, includeInStats: true,
      competenceMonth: month, competenceYear: year, createdAt: 1, ...extra,
    }),
  );
}

async function goal(t, userId, name, status, balanceCents = 0, targetCents = 100000, createdAt = 1) {
  return t.run((c) =>
    c.db.insert("savingsPots", {
      userId, name, kind: "goal", status, targetCents, balanceCents,
      builtMaxCents: balanceCents, createdAt, updatedAt: 1,
    }),
  );
}

describe("reserva", () => {
  test("gasto médio vem dos 3 meses anteriores e ignora o fora das estatísticas", async () => {
    const { t, userId } = await setup();
    await expense(t, userId, 2026, 11, 300000);
    await expense(t, userId, 2026, 10, 200000);
    await expense(t, userId, 2026, 9, 100000);
    await expense(t, userId, 2026, 9, 999999, { includeInStats: false });
    await expense(t, userId, 2026, 12, 777777);
    await expense(t, userId, 2026, 8, 555555);
    const avg = await t.run((c) => averageMonthlySpendCents(c, userId, NOW));
    expect(avg).toBe(200000);
  });

  test("ensureReserve cria o pote com alvo de 6 meses e não duplica", async () => {
    const { t, userId } = await setup();
    await expense(t, userId, 2026, 11, 100000);
    const id = await t.run((c) => ensureReserveForUser(c, userId, NOW));
    const again = await t.run((c) => ensureReserveForUser(c, userId, NOW));
    expect(again).toBe(id);
    const pots = await t.run((c) => c.db.query("savingsPots").collect());
    expect(pots).toHaveLength(1);
    expect(pots[0]).toMatchObject({
      name: "Reserva de emergência", kind: "emergency", status: "active", targetCents: 600000,
    });
  });

  test("usa reserveMonths das configurações e o refresh atualiza o alvo", async () => {
    const { t, userId } = await setup();
    await expense(t, userId, 2026, 11, 100000);
    await t.run((c) =>
      c.db.insert("patrimonioSettings", {
        userId, funBudgetCents: 0, scrollMaxCents: 0, reserveMonths: 3, updatedAt: 1,
      }),
    );
    await t.run((c) => ensureReserveForUser(c, userId, NOW));
    await expense(t, userId, 2026, 10, 300000);
    await t.run((c) => ensureReserveForUser(c, userId, NOW));
    const pot = await t.run((c) => c.db.query("savingsPots").first());
    expect(pot.targetCents).toBe(600000);
  });

  test("a listagem recalcula o alvo sem gravar", async () => {
    const { t, userId } = await setup();
    const id = await t.run((c) => ensureReserveForUser(c, userId, NOW));
    await expense(t, userId, 2026, 11, 100000);
    const views = await t.run((c) => listPotsForUser(c, userId, NOW));
    expect(views[0].targetCents).toBe(600000);
    const stored = await t.run((c) => c.db.get(id));
    expect(stored.targetCents).toBe(0);
  });
});

describe("listPots", () => {
  test("destaca o próximo da fila: reserva primeiro, depois a meta ativa", async () => {
    const { t, userId } = await setup();
    await expense(t, userId, 2026, 11, 100000);
    await t.run((c) => ensureReserveForUser(c, userId, NOW));
    await goal(t, userId, "Viagem", "active", 5000, 100000);
    await goal(t, userId, "Moto", "queued");
    let views = await t.run((c) => listPotsForUser(c, userId, NOW));
    expect(views.map((p) => [p.name, p.isNextInQueue])).toEqual([
      ["Reserva de emergência", true], ["Viagem", false], ["Moto", false],
    ]);
    await t.run(async (c) => {
      const r = await c.db.query("savingsPots").withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", "emergency")).first();
      await c.db.patch(r._id, { balanceCents: 600000 });
    });
    views = await t.run((c) => listPotsForUser(c, userId, NOW));
    expect(views.find((p) => p.isNextInQueue).name).toBe("Viagem");
    expect(views.find((p) => p.name === "Viagem").progressPct).toBe(5);
  });

  test("meta concluída libera na hora e arquivadas somem", async () => {
    const { t, userId } = await setup();
    await goal(t, userId, "Feita", "completed", 100000);
    await goal(t, userId, "Velha", "archived");
    const views = await t.run((c) => listPotsForUser(c, userId, NOW));
    expect(views).toHaveLength(1);
    expect(views[0].instantWithdrawal).toBe(true);
  });
});

describe("managePot e meta ativa", () => {
  test("a primeira meta nasce ativa e as seguintes na fila", async () => {
    const { t, userId } = await setup();
    const a = await t.run((c) => managePotForUser(c, userId, { action: "create", name: "A", targetCents: 1000 }, NOW));
    const b = await t.run((c) => managePotForUser(c, userId, { action: "create", name: "B", targetCents: 1000 }, NOW + 1));
    expect((await t.run((c) => c.db.get(a.potId))).status).toBe("active");
    expect((await t.run((c) => c.db.get(b.potId))).status).toBe("queued");
  });

  test("setActiveGoal deixa só uma ativa", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active");
    const b = await goal(t, userId, "B", "queued");
    await t.run((c) => setActiveGoalForUser(c, userId, b, NOW));
    expect((await t.run((c) => c.db.get(a))).status).toBe("queued");
    expect((await t.run((c) => c.db.get(b))).status).toBe("active");
  });

  test("setActiveGoal recusa reserva e meta concluída", async () => {
    const { t, userId } = await setup();
    const r = await t.run((c) => ensureReserveForUser(c, userId, NOW));
    const done = await goal(t, userId, "Feita", "completed");
    await expect(t.run((c) => setActiveGoalForUser(c, userId, r, NOW))).rejects.toThrow(/meta/);
    await expect(t.run((c) => setActiveGoalForUser(c, userId, done, NOW))).rejects.toThrow(/concluída/);
  });

  test("update muda nome e alvo; o alvo da reserva não muda na mão", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active");
    await t.run((c) => managePotForUser(c, userId, { action: "update", potId: a, name: " Novo ", targetCents: 5000 }, NOW));
    expect(await t.run((c) => c.db.get(a))).toMatchObject({ name: "Novo", targetCents: 5000 });
    const r = await t.run((c) => ensureReserveForUser(c, userId, NOW));
    await expect(
      t.run((c) => managePotForUser(c, userId, { action: "update", potId: r, targetCents: 5000 }, NOW)),
    ).rejects.toThrow(/calculado/);
  });

  test("arquivar promove a próxima da fila e recusa pote com saldo ou a reserva", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active", 0, 1000, 1);
    const b = await goal(t, userId, "B", "queued", 0, 1000, 2);
    const full = await goal(t, userId, "Cheia", "queued", 500, 100000, 3);
    const r = await t.run((c) => ensureReserveForUser(c, userId, NOW));
    await t.run((c) => managePotForUser(c, userId, { action: "archive", potId: a }, NOW));
    expect((await t.run((c) => c.db.get(a))).status).toBe("archived");
    expect((await t.run((c) => c.db.get(b))).status).toBe("active");
    await expect(t.run((c) => managePotForUser(c, userId, { action: "archive", potId: full }, NOW))).rejects.toThrow(/saldo/);
    await expect(t.run((c) => managePotForUser(c, userId, { action: "archive", potId: r }, NOW))).rejects.toThrow(/reserva/);
  });

  test("criar exige nome e alvo positivo", async () => {
    const { t, userId } = await setup();
    await expect(t.run((c) => managePotForUser(c, userId, { action: "create", name: " ", targetCents: 100 }, NOW))).rejects.toThrow(/nome/);
    await expect(t.run((c) => managePotForUser(c, userId, { action: "create", name: "A", targetCents: 0 }, NOW))).rejects.toThrow(/maior que zero/);
  });
});

describe("depósito e retirada", () => {
  test("depósito soma no saldo e dá XP uma vez", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active", 1000);
    const r = await t.run((c) => addDepositForUser(c, userId, { potId: a, amountCents: 500 }, NOW));
    expect(r).toMatchObject({ balanceCents: 1500, xpAwarded: 25, completed: false });
    const hero = await t.run((c) => c.db.query("heroProgress").first());
    expect(hero.xp).toBe(25);
    const ev = await t.run((c) => c.db.query("xpEvents").first());
    expect(ev.refId).toBe(`transfer:${r.movementId}`);
  });

  test("depósito que atinge o alvo conclui a meta", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active", 900, 1000);
    const r = await t.run((c) => addDepositForUser(c, userId, { potId: a, amountCents: 100 }, NOW));
    expect(r.completed).toBe(true);
    expect((await t.run((c) => c.db.get(a))).status).toBe("completed");
  });

  test("retirada comum espera pela faixa do valor e não mexe no saldo", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active", 100000);
    const small = await t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents: 5000, reason: "conserto", kind: "common" }, NOW));
    const big = await t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents: 60000, reason: "viagem", kind: "common" }, NOW));
    expect(small).toMatchObject({ status: "waiting", releaseAt: NOW + 24 * 3600e3, balanceCents: 100000 });
    expect(big.releaseAt).toBe(NOW + 168 * 3600e3);
    expect((await t.run((c) => c.db.get(a))).balanceCents).toBe(100000);
    const views = await t.run((c) => listPotsForUser(c, userId, NOW));
    expect(views[0].pendingMovements).toHaveLength(2);
  });

  test("emergência e meta concluída confirmam na hora", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active", 100000);
    const done = await goal(t, userId, "Feita", "completed", 50000);
    const e = await t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents: 30000, reason: "hospital", kind: "emergency" }, NOW));
    const d = await t.run((c) => requestWithdrawalForUser(c, userId, { potId: done, amountCents: 20000, reason: "usei", kind: "common" }, NOW));
    expect(e).toMatchObject({ status: "confirmed", balanceCents: 70000 });
    expect(d).toMatchObject({ status: "confirmed", balanceCents: 30000 });
  });

  test("exige motivo, valor positivo e saldo", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active", 1000);
    const w = (amountCents, reason) =>
      t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents, reason, kind: "common" }, NOW));
    await expect(w(100, "  ")).rejects.toThrow(/motivo/);
    await expect(w(0, "x")).rejects.toThrow(/maior que zero/);
    await expect(w(5000, "x")).rejects.toThrow(/saldo/);
  });

  test("cancelar só vale para retirada esperando", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active", 1000);
    const w = await t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents: 100, reason: "x", kind: "common" }, NOW));
    await t.run((c) => cancelWithdrawalForUser(c, userId, w.movementId));
    expect((await t.run((c) => c.db.get(w.movementId))).status).toBe("cancelled");
    await expect(t.run((c) => cancelWithdrawalForUser(c, userId, w.movementId))).rejects.toThrow(/esperando/);
  });

  test("não mexe em pote de outra pessoa", async () => {
    const { t, userId } = await setup();
    const other = await t.run((c) => c.db.insert("users", { email: "b@b.com" }));
    const a = await goal(t, other, "A", "active", 1000);
    await expect(t.run((c) => addDepositForUser(c, userId, { potId: a, amountCents: 5 }, NOW))).rejects.toThrow(/não encontrado/);
  });
});

describe("releaseDueWithdrawals", () => {
  test("confirma o que venceu e devolve o que avisar", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "Viagem", "active", 100000);
    const due = await t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents: 5000, reason: "x", kind: "common" }, NOW));
    const later = await t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents: 60000, reason: "y", kind: "common" }, NOW));
    const out = await t.mutation(internal.patrimonio.pots.releaseDueWithdrawals, { nowMs: NOW + 25 * 3600e3 });
    expect(out).toEqual([{ userId, potName: "Viagem", amountCents: 5000 }]);
    expect((await t.run((c) => c.db.get(due.movementId))).status).toBe("confirmed");
    expect((await t.run((c) => c.db.get(later.movementId))).status).toBe("waiting");
    expect((await t.run((c) => c.db.get(a))).balanceCents).toBe(95000);
    const again = await t.mutation(internal.patrimonio.pots.releaseDueWithdrawals, { nowMs: NOW + 25 * 3600e3 });
    expect(again).toEqual([]);
  });

  test("retirada sem saldo no vencimento é cancelada", async () => {
    const { t, userId } = await setup();
    const a = await goal(t, userId, "A", "active", 6000);
    await t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents: 5000, reason: "x", kind: "common" }, NOW));
    await t.run((c) => requestWithdrawalForUser(c, userId, { potId: a, amountCents: 5000, reason: "y", kind: "emergency" }, NOW));
    const out = await t.mutation(internal.patrimonio.pots.releaseDueWithdrawals, { nowMs: NOW + 25 * 3600e3 });
    expect(out).toEqual([]);
    const m = await t.run((c) => c.db.query("potMovements").withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "cancelled")).collect());
    expect(m).toHaveLength(1);
  });
});

describe("funções públicas", () => {
  test("usam o usuário da sessão", async () => {
    installFakeGateKey();
    const { t, userId } = await setup();
    const asUser = await asGateKeyUser(t, userId);
    await asUser.mutation(api.patrimonio.pots.ensureReserve, {});
    const created = await asUser.mutation(api.patrimonio.pots.managePot, { action: "create", name: "Viagem", targetCents: 10000 });
    await asUser.mutation(api.patrimonio.pots.addDeposit, { potId: created.potId, amountCents: 2500 });
    const views = await asUser.query(api.patrimonio.pots.list, {});
    expect(views.map((p) => p.name)).toEqual(["Reserva de emergência", "Viagem"]);
    expect(views[1].balanceCents).toBe(2500);
    const w = await asUser.mutation(api.patrimonio.pots.requestWithdrawal, { potId: created.potId, amountCents: 1000, reason: "x", kind: "common" });
    await asUser.mutation(api.patrimonio.pots.cancelWithdrawal, { movementId: w.movementId });
    await asUser.mutation(api.patrimonio.pots.setActiveGoal, { potId: created.potId });
    await asUser.mutation(api.patrimonio.pots.refreshReserveTarget, {});
  });
});
