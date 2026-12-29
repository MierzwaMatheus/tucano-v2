// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { asGateKeyUser } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const at = (year, month, day) => Date.UTC(year, month - 1, day, 15);
const goTo = (year, month, day) => vi.setSystemTime(at(year, month, day));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  goTo(2026, 12, 15);
});
afterEach(() => vi.useRealTimers());

async function setup() {
  const t = convexTest(schema, modules);
  const [a, b] = await t.run(async (c) => [
    await c.db.insert("users", { email: "a@test.com" }),
    await c.db.insert("users", { email: "b@test.com" }),
  ]);
  const card = (userId, name, closingDay, paymentDay) =>
    t.run((c) =>
      c.db.insert("creditCards", { userId, name, closingDay, paymentDay, isEnabled: true, createdAt: 1 }),
    );
  const months = async (ruleId) =>
    t.run(async (c) => {
      const rows = await c.db
        .query("transactions")
        .withIndex("by_recurring_rule_period", (q) => q.eq("recurringRuleId", ruleId))
        .collect();
      return rows;
    });
  const cron = () => t.mutation(internal.recurring.generateUpcoming, {});
  return { t, a, b, card, months, cron, asA: await asGateKeyUser(t, a), asB: await asGateKeyUser(t, b) };
}

const base = (extra = {}) => ({
  type: "expense", name: "Netflix", amountCents: 5500, date: at(2026, 12, 10), ...extra,
});
const key = (tx) => `${tx.competenceYear}-${String(tx.competenceMonth).padStart(2, "0")}`;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

describe("criar e gerar", () => {
  test("cria 12 meses contando o atual, com a data da cobrança de cada mês", async () => {
    const { asA, months } = await setup();
    const id = await asA.mutation(api.recurring.create, base({ date: at(2026, 12, 31) }));
    const txs = await months(id);
    expect(txs.map(key)).toEqual([
      "2026-12", "2027-01", "2027-02", "2027-03", "2027-04", "2027-05",
      "2027-06", "2027-07", "2027-08", "2027-09", "2027-10", "2027-11",
    ]);
    expect(txs.slice(0, 3).map((x) => day(x.date))).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
    expect(txs.every((x) => x.dueDate === x.date && x.status === "pending" && x.isRecurring)).toBe(true);
  });

  test("cron não duplica e completa só o mês que falta", async () => {
    const { asA, months, cron } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    expect((await cron()).created).toBe(0);
    goTo(2027, 1, 1);
    expect((await cron()).created).toBe(1);
    expect((await cron()).created).toBe(0);
    const txs = await months(id);
    expect(txs).toHaveLength(13);
    expect(key(txs[12])).toBe("2027-12");
  });

  test("respeita o fim e a pausa e o cancelamento", async () => {
    const { asA, months, cron } = await setup();
    const ended = await asA.mutation(api.recurring.create, base({ endMonth: 2, endYear: 2027 }));
    const paused = await asA.mutation(api.recurring.create, base());
    const cancelled = await asA.mutation(api.recurring.create, base());
    await asA.mutation(api.recurring.pause, { ruleId: paused });
    await asA.mutation(api.recurring.cancel, { ruleId: cancelled });
    goTo(2027, 3, 1);
    expect((await cron()).created).toBe(0);
    expect(await months(ended)).toHaveLength(3);
    expect(await months(paused)).toHaveLength(0);
    expect(await months(cancelled)).toHaveLength(0);
  });

  test("cron passa por todas as regras em lotes", async () => {
    const { t, asA, cron } = await setup();
    for (let i = 0; i < 30; i++) await asA.mutation(api.recurring.create, base({ name: `R${i}` }));
    goTo(2027, 1, 5);
    vi.useFakeTimers();
    goTo(2027, 1, 5);
    await cron();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const all = await t.run((c) => c.db.query("transactions").collect());
    expect(all).toHaveLength(30 * 13);
  });

  test("valida valor, nome, dia e fim", async () => {
    const { asA } = await setup();
    await expect(asA.mutation(api.recurring.create, base({ amountCents: 0 }))).rejects.toThrow(/valor/i);
    await expect(asA.mutation(api.recurring.create, base({ name: " " }))).rejects.toThrow(/nome/i);
    await expect(asA.mutation(api.recurring.create, base({ dueDay: 32 }))).rejects.toThrow(/dia/i);
    await expect(
      asA.mutation(api.recurring.create, base({ endMonth: 1, endYear: 2026 })),
    ).rejects.toThrow(/fim/i);
  });
});

describe("mês apagado de propósito", () => {
  test("no meio da série não volta no cron nem ao retomar", async () => {
    const { asA, months, cron } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    const march = (await months(id)).find((x) => key(x) === "2027-03");
    await asA.mutation(api.transactions.deleteTransaction, { id: march._id, mode: "single" });
    goTo(2027, 1, 1);
    await cron();
    expect((await months(id)).map(key)).not.toContain("2027-03");
    await asA.mutation(api.recurring.pause, { ruleId: id, fromMonth: 2, fromYear: 2027 });
    await asA.mutation(api.recurring.resume, { ruleId: id, fromMonth: 2, fromYear: 2027 });
    const after = (await months(id)).map(key);
    expect(after).not.toContain("2027-03");
    expect(after).toContain("2027-02");
    expect(after).toContain("2027-04");
  });

  test("o último mês apagado não volta, e o seguinte nasce normalmente", async () => {
    const { asA, months, cron } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    const last = (await months(id)).at(-1);
    await asA.mutation(api.transactions.deleteTransaction, { id: last._id, mode: "single" });
    await cron();
    expect(await months(id)).toHaveLength(11);
    goTo(2027, 1, 1);
    await cron();
    const keys = (await months(id)).map(key);
    expect(keys).not.toContain("2027-11");
    expect(keys.at(-1)).toBe("2027-12");
  });

  test("esta e futuras cancela a partir daquele mês e mantém os pagos", async () => {
    const { asA, months, t, cron } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    const txs = await months(id);
    await t.run((c) => c.db.patch(txs[4]._id, { status: "paid" }));
    await asA.mutation(api.transactions.deleteTransaction, { id: txs[2]._id, mode: "thisAndFuture" });
    expect((await months(id)).map(key)).toEqual(["2026-12", "2027-01", "2027-04"]);
    const detail = await asA.query(api.recurring.get, { ruleId: id });
    expect(detail.rule).toMatchObject({ status: "cancelled", end: { month: 1, year: 2027 } });
    goTo(2027, 6, 1);
    await cron();
    expect(await months(id)).toHaveLength(3);
  });
});

describe("cartão", () => {
  test("cobrança depois do fechamento cai na fatura seguinte, com o vencimento dela", async () => {
    const { a, asA, card, months } = await setup();
    const nubank = await card(a, "Nubank", 5, 12);
    const id = await asA.mutation(api.recurring.create, base({ creditCardId: nubank }));
    const [first, second] = await months(id);
    expect([key(first), day(first.date), day(first.dueDate)]).toEqual(["2027-01", "2026-12-10", "2027-01-12"]);
    expect([key(second), day(second.date), day(second.dueDate)]).toEqual(["2027-02", "2027-01-10", "2027-02-12"]);
    expect(first.isCredit).toBe(true);
  });

  test("dias 30 e 31 em meses curtos não repetem nem pulam mês", async () => {
    const { a, asA, card, months } = await setup();
    for (const [closing, due] of [[31, 30], [30, 31], [31, 31], [29, 30], [30, 29]]) {
      const c = await card(a, `C${closing}${due}`, closing, 10);
      const id = await asA.mutation(api.recurring.create, base({ creditCardId: c, date: at(2026, 12, due) }));
      const keys = (await months(id)).map(key);
      expect(new Set(keys).size, `${closing}/${due}`).toBe(keys.length);
      expect(keys.at(-1)).toBe("2027-11");
      expect(keys.length).toBe(keys[0] === "2026-12" ? 12 : 11);
    }
  });

  test("trocar para um cartão que já fechou não cobra duas vezes o mesmo mês", async () => {
    const { a, asA, card, months } = await setup();
    const nubank = await card(a, "Nubank", 5, 12);
    const id = await asA.mutation(api.recurring.create, base());
    await asA.mutation(api.recurring.update, { ruleId: id, creditCardId: nubank, fromMonth: 3, fromYear: 2027 });
    const txs = await months(id);
    expect(txs.map(key)).toEqual([
      "2026-12", "2027-01", "2027-02", "2027-04", "2027-05", "2027-06",
      "2027-07", "2027-08", "2027-09", "2027-10", "2027-11",
    ]);
    expect(txs[2].creditCardId).toBeUndefined();
    expect([day(txs[3].date), day(txs[3].dueDate), txs[3].isCredit]).toEqual(["2027-03-10", "2027-04-12", true]);
    expect(new Set(txs.map((x) => day(x.date))).size).toBe(txs.length);
  });

  test("voltar para fora do cartão preenche o mês e mantém um por mês", async () => {
    const { a, asA, card, months } = await setup();
    const nubank = await card(a, "Nubank", 5, 12);
    const id = await asA.mutation(api.recurring.create, base());
    const from = { fromMonth: 3, fromYear: 2027 };
    await asA.mutation(api.recurring.update, { ruleId: id, creditCardId: nubank, ...from });
    await asA.mutation(api.recurring.update, { ruleId: id, creditCardId: null, ...from });
    const txs = await months(id);
    expect(txs).toHaveLength(12);
    expect(txs.every((x) => !x.isCredit && !x.creditCardId && x.dueDate === x.date)).toBe(true);
  });

  test("mês atual pago: a troca de cartão começa no seguinte sem repetir a cobrança", async () => {
    const { t, a, asA, card, months } = await setup();
    const nubank = await card(a, "Nubank", 5, 12);
    const id = await asA.mutation(api.recurring.create, base());
    const [dec] = await months(id);
    await t.run((c) => c.db.patch(dec._id, { status: "paid" }));
    await asA.mutation(api.recurring.update, { ruleId: id, creditCardId: nubank });
    const txs = await months(id);
    expect(txs[0]).toMatchObject({ _id: dec._id, status: "paid", isCredit: false });
    expect([key(txs[1]), day(txs[1].date)]).toEqual(["2027-02", "2027-01-10"]);
  });
});

describe("alterar, pausar e retomar", () => {
  test("reajuste vale do mês em diante, sem mexer em pago nem em mês editado à parte", async () => {
    const { t, asA, months, cron } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    const txs = await months(id);
    await t.run(async (c) => {
      await c.db.patch(txs[3]._id, { status: "paid" });
      await c.db.patch(txs[4]._id, { isRuleOverride: true, amountCents: 999 });
    });
    await asA.mutation(api.recurring.update, { ruleId: id, amountCents: 6000, fromMonth: 2, fromYear: 2027 });
    expect((await months(id)).slice(0, 7).map((x) => x.amountCents)).toEqual([
      5500, 5500, 6000, 5500, 999, 6000, 6000,
    ]);
    const list = await asA.query(api.recurring.list, {});
    expect(list.rules[0]).toMatchObject({
      amountCents: 5500, upcomingAmount: { amountCents: 6000, month: 2, year: 2027 },
    });
    const { changes } = await asA.query(api.recurring.get, { ruleId: id });
    expect(changes).toMatchObject([
      { field: "amountCents", before: "5500", after: "6000", from: { month: 2, year: 2027 } },
    ]);
    goTo(2027, 1, 2);
    await cron();
    expect((await months(id)).at(-1).amountCents).toBe(6000);
  });

  test("sem mudança real não grava histórico", async () => {
    const { asA } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    await asA.mutation(api.recurring.update, { ruleId: id, amountCents: 5500, name: "Netflix" });
    expect((await asA.query(api.recurring.get, { ruleId: id })).changes).toEqual([]);
  });

  test("retomar usa o valor certo de cada mês e a pausa não é preenchida depois", async () => {
    const { a, asA, card, months } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    await asA.mutation(api.recurring.update, { ruleId: id, amountCents: 6000, fromMonth: 5, fromYear: 2027 });
    expect(await asA.mutation(api.recurring.pause, { ruleId: id, fromMonth: 1, fromYear: 2027 })).toEqual({ removed: 11 });
    await asA.mutation(api.recurring.resume, { ruleId: id, fromMonth: 4, fromYear: 2027 });
    const txs = await months(id);
    expect(txs.map(key).slice(0, 3)).toEqual(["2026-12", "2027-04", "2027-05"]);
    expect(txs.slice(1, 3).map((x) => x.amountCents)).toEqual([5500, 6000]);
    const same = await card(a, "Inter", 20, 25);
    await asA.mutation(api.recurring.update, { ruleId: id, creditCardId: same, fromMonth: 1, fromYear: 2027 });
    expect((await months(id)).map(key).slice(0, 2)).toEqual(["2026-12", "2027-04"]);
  });

  test("mudar o fim apaga o que passa dele e tirar o fim volta a gerar", async () => {
    const { asA, months } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    await asA.mutation(api.recurring.update, { ruleId: id, end: { month: 2, year: 2027 } });
    expect(await months(id)).toHaveLength(3);
    await asA.mutation(api.recurring.update, { ruleId: id, end: null });
    expect(await months(id)).toHaveLength(12);
  });

  test("situações inválidas e meses fora do alcance são recusados", async () => {
    const { asA } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    await expect(asA.mutation(api.recurring.resume, { ruleId: id })).rejects.toThrow(/pausada/);
    await expect(
      asA.mutation(api.recurring.pause, { ruleId: id, fromMonth: 1, fromYear: 2029 }),
    ).rejects.toThrow(/2027-11/);
    await asA.mutation(api.recurring.cancel, { ruleId: id });
    await expect(asA.mutation(api.recurring.update, { ruleId: id, amountCents: 1 })).rejects.toThrow(/cancelada/);
    await expect(asA.mutation(api.recurring.cancel, { ruleId: id })).rejects.toThrow(/cancelada/);
  });
});

describe("listar e dono", () => {
  test("totais separam assinatura, conta fixa e receita e ignoram o que não está ativo", async () => {
    const { asA } = await setup();
    await asA.mutation(api.recurring.create, base({ isSubscription: true }));
    await asA.mutation(api.recurring.create, base({ name: "Aluguel", amountCents: 200000 }));
    await asA.mutation(api.recurring.create, base({ name: "Salário", amountCents: 900000, type: "income" }));
    await asA.mutation(api.recurring.create, base({ name: "Fora", includeInStats: false }));
    const gym = await asA.mutation(api.recurring.create, base({ name: "Academia" }));
    await asA.mutation(api.recurring.pause, { ruleId: gym });
    const { rules, totals } = await asA.query(api.recurring.list, {});
    expect(rules).toHaveLength(5);
    expect(totals).toEqual({
      subscriptions: { count: 1, monthlyCents: 5500, yearlyCents: 66000 },
      fixedBills: { count: 1, monthlyCents: 200000, yearlyCents: 2400000 },
      expenses: { count: 2, monthlyCents: 205500, yearlyCents: 2466000 },
      income: { count: 1, monthlyCents: 900000, yearlyCents: 10800000 },
    });
    expect(rules.find((r) => r.name === "Aluguel").next).toMatchObject({ month: 12, year: 2026, amountCents: 200000 });
  });

  test("outra pessoa não vê nem altera, e não dá para usar cartão alheio", async () => {
    const { asA, asB, b, card } = await setup();
    const id = await asA.mutation(api.recurring.create, base());
    const foreign = await card(b, "Alheio", 5, 12);
    expect((await asB.query(api.recurring.list, {})).rules).toEqual([]);
    await expect(asB.query(api.recurring.get, { ruleId: id })).rejects.toThrow(/não encontrada/);
    for (const name of ["update", "pause", "resume", "cancel"])
      await expect(asB.mutation(api.recurring[name], { ruleId: id })).rejects.toThrow(/não encontrada/);
    await expect(asA.mutation(api.recurring.create, base({ creditCardId: foreign }))).rejects.toThrow();
    await expect(asA.mutation(api.recurring.update, { ruleId: id, creditCardId: foreign })).rejects.toThrow();
  });

  test("addTransaction recorrente cria a regra e respeita o status do primeiro mês", async () => {
    const { t, asA, months } = await setup();
    const id = await asA.mutation(api.transactions.addTransaction, {
      ...base(), status: "paid", isCredit: false, isRecurring: true, includeInStats: true,
    });
    const txs = await months(id);
    expect(txs).toHaveLength(12);
    expect(txs.map((x) => x.status).filter((s) => s === "paid")).toHaveLength(1);
    expect(txs[0].status).toBe("paid");
    expect(await t.run((c) => c.db.query("recurringRules").collect())).toHaveLength(1);
  });
});

describe("migração das séries antigas", () => {
  async function serie(t, userId, group, from, amounts, extra = {}) {
    return t.run(async (c) => {
      for (const [i, amountCents] of amounts.entries()) {
        const index = from.year * 12 + from.month - 1 + i;
        if (amountCents === null) continue;
        await c.db.insert("transactions", {
          userId, type: "expense", name: group, amountCents, date: at(2026, 6, 8), status: "pending",
          isCredit: false, isRecurring: true, includeInStats: true, recurringGroupId: group,
          competenceMonth: (index % 12) + 1, competenceYear: Math.floor(index / 12), createdAt: 1, ...extra,
        });
      }
    });
  }
  const snapshot = (t) =>
    t.run(async (c) =>
      (await c.db.query("transactions").collect()).map(({ recurringRuleId, isRuleOverride, ...x }) => x),
    );

  test("prévia não grava; de verdade liga tudo uma vez só, sem mudar valores", async () => {
    const { t, a, asA, months, cron } = await setup();
    await serie(t, a, "luz", { month: 12, year: 2026 }, [5000, 8000, ...Array(10).fill(5000)]);
    await serie(t, a, "curta", { month: 6, year: 2026 }, [100, 100, 100, 100, 100, 100, 100, null, 100]);
    await serie(t, a, "velha", { month: 1, year: 2026 }, [100, 100]);
    await serie(t, a, "dup1", { month: 12, year: 2026 }, [300, 300], { name: "Água" });
    await serie(t, a, "dup2", { month: 1, year: 2027 }, [300], { name: "agua" });
    const before = await snapshot(t);

    const preview = await t.action(internal.recurringMigration.migrateAll, {});
    expect(preview).toMatchObject({ dryRun: true, total: 5, active: 4, cancelled: 1, alreadyMigrated: 0 });
    expect(await t.run((c) => c.db.query("recurringRules").collect())).toEqual([]);
    expect(preview.needsDecision.map((s) => s.groupId).sort()).toEqual(["curta", "dup1", "dup2"]);
    expect(preview.possibleDuplicates).toEqual([
      { names: ["Água", "agua"], groupIds: ["dup1", "dup2"], months: ["2027-01"] },
    ]);

    const real = await t.action(internal.recurringMigration.migrateAll, { dryRun: false });
    expect(real.series.find((s) => s.groupId === "luz")).toMatchObject({ otherAmounts: [{ month: "2027-01", amount: 80 }], amount: 50 });
    const again = await t.action(internal.recurringMigration.migrateAll, { dryRun: false });
    expect(again).toMatchObject({ total: 0, alreadyMigrated: 5 });
    await cron();
    expect(await snapshot(t)).toEqual(before);

    const rules = await t.run((c) => c.db.query("recurringRules").collect());
    expect(rules).toHaveLength(5);
    const by = Object.fromEntries(rules.map((r) => [r.legacyGroupId, r]));
    expect(by.luz).toMatchObject({ status: "active", amountCents: 5000, dueDay: 8 });
    expect(by.luz.endMonth).toBeUndefined();
    expect((await months(by.luz._id)).map((x) => !!x.isRuleOverride)).toEqual([false, true, ...Array(10).fill(false)]);
    expect(by.curta).toMatchObject({ status: "active", endMonth: 2, endYear: 2027 });
    expect(by.velha).toMatchObject({ status: "cancelled", endMonth: 2, endYear: 2026 });

    await asA.mutation(api.recurring.update, { ruleId: by.curta._id, end: null });
    const keys = (await months(by.curta._id)).map(key);
    expect(keys).not.toContain("2027-01");
    expect(keys.at(-1)).toBe("2027-11");
    expect(new Set(keys).size).toBe(keys.length);
  });

  test("lotes seguem pelo cursor", async () => {
    const { t, a } = await setup();
    for (const g of ["a", "b", "c"]) await serie(t, a, g, { month: 12, year: 2026 }, [100]);
    const run = (cursor) =>
      t.mutation(internal.recurringMigration.migrateBatch, { dryRun: false, batchSize: 2, cursor });
    const one = await run(null);
    expect(one.series.map((s) => s.groupId)).toEqual(["a", "b"]);
    const two = await run(one.cursor);
    expect(two.series.map((s) => s.groupId)).toEqual(["c"]);
    expect(two.cursor).toBeNull();
  });
});
