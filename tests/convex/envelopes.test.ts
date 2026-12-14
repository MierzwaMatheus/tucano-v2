// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, describe } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { asGateKeyUser } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");

const DEC_13_2025 = Date.UTC(2025, 11, 13, 15);
const JAN_10_2026 = Date.UTC(2026, 0, 10, 15);

async function setup() {
  const t = convexTest(schema, modules);
  const [a, b] = await t.run(async (c) => [
    await c.db.insert("users", { email: "a@test.com" }),
    await c.db.insert("users", { email: "b@test.com" }),
  ]);
  return { t, a, b, asA: await asGateKeyUser(t, a), asB: await asGateKeyUser(t, b) };
}

function tx(userId, overrides = {}) {
  return {
    userId,
    type: "expense",
    name: "Item",
    amountCents: 1000,
    date: DEC_13_2025,
    status: "paid",
    isCredit: false,
    isRecurring: false,
    includeInStats: true,
    competenceMonth: 12,
    competenceYear: 2025,
    createdAt: 1,
    ...overrides,
  };
}

async function insertTx(t, userId, overrides = {}) {
  return t.run((c) => c.db.insert("transactions", tx(userId, overrides)));
}

async function insertInstallments(t, userId, groupId, count, amountCents) {
  return t.run(async (c) => {
    const ids = [];
    for (let i = 0; i < count; i++) {
      ids.push(
        await c.db.insert(
          "transactions",
          tx(userId, {
            name: "Passagem",
            amountCents,
            status: i === 0 ? "paid" : "pending",
            installmentGroupId: groupId,
            installmentNumber: i + 1,
            totalInstallments: count,
            competenceMonth: ((11 + i) % 12) + 1,
            competenceYear: 2025 + Math.floor((11 + i) / 12),
          }),
        ),
      );
    }
    return ids;
  });
}

async function envelopeOf(t, txId) {
  return (await t.run((c) => c.db.get(txId))).envelopeId;
}

describe("tipos de envelope", () => {
  test("cria, renomeia, arquiva e lista só os ativos por padrão", async () => {
    const { asA } = await setup();
    const typeId = await asA.mutation(api.envelopes.createType, { name: " Saída com amigos " });
    await asA.mutation(api.envelopes.createType, { name: "Viagem" });
    await expect(asA.mutation(api.envelopes.createType, { name: "viagem" })).rejects.toThrow();

    await asA.mutation(api.envelopes.updateType, { typeId, name: "Rolê" });
    let types = await asA.query(api.envelopes.listTypes, {});
    expect(types.map((x) => x.name).sort()).toEqual(["Rolê", "Viagem"]);

    await asA.mutation(api.envelopes.updateType, { typeId, isArchived: true });
    types = await asA.query(api.envelopes.listTypes, {});
    expect(types.map((x) => x.name)).toEqual(["Viagem"]);
    const all = await asA.query(api.envelopes.listTypes, { includeArchived: true });
    expect(all).toHaveLength(2);
  });

  test("criar envelope com nome de tipo novo cria o tipo; nome existente reaproveita", async () => {
    const { asA } = await setup();
    const e1 = await asA.mutation(api.envelopes.create, {
      name: "Saída 13/12",
      typeName: "Saída com amigos",
      date: DEC_13_2025,
    });
    const e2 = await asA.mutation(api.envelopes.create, {
      name: "Saída 20/12",
      typeName: "saída com amigos",
      date: DEC_13_2025,
    });
    const types = await asA.query(api.envelopes.listTypes, {});
    expect(types).toHaveLength(1);
    const g1 = await asA.query(api.envelopes.get, { envelopeId: e1 });
    const g2 = await asA.query(api.envelopes.get, { envelopeId: e2 });
    expect(g1.envelope.typeId).toBe(g2.envelope.typeId);
    expect(g1.envelope.typeName).toBe("Saída com amigos");
  });

  test("criar envelope sem tipo é recusado", async () => {
    const { asA } = await setup();
    await expect(
      asA.mutation(api.envelopes.create, { name: "X", date: DEC_13_2025 }),
    ).rejects.toThrow();
  });
});

describe("totais do envelope", () => {
  test("líquido desconta receitas; bruto soma despesas; pendências separadas", async () => {
    const { t, a, asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, {
      name: "Saída 13/12",
      typeName: "Saída com amigos",
      date: DEC_13_2025,
    });
    const uber = await insertTx(t, a, { name: "Uber", amountCents: 4000 });
    const bar = await insertTx(t, a, { name: "Bar", amountCents: 12000, status: "pending" });
    const back = await insertTx(t, a, { name: "Amigo devolveu", type: "income", amountCents: 2000 });

    await asA.mutation(api.envelopes.addTransactions, {
      envelopeId,
      transactionIds: [uber, bar, back],
    });
    const view = await asA.query(api.envelopes.get, { envelopeId });
    expect(view.totals).toMatchObject({
      expenseCents: 16000,
      incomeCents: 2000,
      netCents: 14000,
      pendingCents: 12000,
    });
    expect(view.transactions).toHaveLength(3);
    expect(view.pending.map((x) => x._id)).toEqual([bar]);
    expect(view.envelope).toMatchObject({ netCents: 14000, transactionCount: 3, status: "open" });
  });
});

describe("parcelado entra e sai inteiro", () => {
  test("vincular uma parcela vincula o grupo todo; desvincular tira todas", async () => {
    const { t, a, asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, {
      name: "Natal",
      typeName: "Viagem",
      date: DEC_13_2025,
    });
    const parts = await insertInstallments(t, a, "grp1", 3, 10000);

    const r = await asA.mutation(api.envelopes.addTransactions, {
      envelopeId,
      transactionIds: [parts[1]],
    });
    expect(r.linked).toBe(3);
    for (const id of parts) expect(await envelopeOf(t, id)).toBe(envelopeId);

    const view = await asA.query(api.envelopes.get, { envelopeId });
    expect(view.totals.expenseCents).toBe(30000);

    await asA.mutation(api.envelopes.removeTransaction, { transactionId: parts[2] });
    for (const id of parts) expect(await envelopeOf(t, id)).toBeUndefined();
  });

  test("recorrente: só a ocorrência escolhida", async () => {
    const { t, a, asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, {
      name: "Natal",
      typeName: "Viagem",
      date: DEC_13_2025,
    });
    const r1 = await insertTx(t, a, { isRecurring: true, recurringGroupId: "rec" });
    const r2 = await insertTx(t, a, { isRecurring: true, recurringGroupId: "rec", competenceMonth: 1, competenceYear: 2026 });
    await asA.mutation(api.envelopes.addTransactions, { envelopeId, transactionIds: [r1] });
    expect(await envelopeOf(t, r1)).toBe(envelopeId);
    expect(await envelopeOf(t, r2)).toBeUndefined();
  });
});

describe("um lançamento em só um envelope", () => {
  test("vincular a outro envelope move", async () => {
    const { t, a, asA } = await setup();
    const e1 = await asA.mutation(api.envelopes.create, { name: "A", typeName: "T", date: DEC_13_2025 });
    const e2 = await asA.mutation(api.envelopes.create, { name: "B", typeName: "T", date: DEC_13_2025 });
    const id = await insertTx(t, a, { amountCents: 5000 });

    await asA.mutation(api.envelopes.addTransactions, { envelopeId: e1, transactionIds: [id] });
    const r = await asA.mutation(api.envelopes.addTransactions, { envelopeId: e2, transactionIds: [id] });
    expect(r.moved).toBe(1);
    expect(await envelopeOf(t, id)).toBe(e2);
    expect((await asA.query(api.envelopes.get, { envelopeId: e1 })).totals.netCents).toBe(0);
    expect((await asA.query(api.envelopes.get, { envelopeId: e2 })).totals.netCents).toBe(5000);
  });
});

describe("ciclo de vida", () => {
  test("fechar, editar fechado, reabrir e listar abertos", async () => {
    const { t, a, asA } = await setup();
    const e1 = await asA.mutation(api.envelopes.create, { name: "A", typeName: "T", date: DEC_13_2025 });
    const e2 = await asA.mutation(api.envelopes.create, { name: "B", typeName: "T", date: DEC_13_2025 });
    await asA.mutation(api.envelopes.close, { envelopeId: e1 });
    let open = await asA.query(api.envelopes.listOpen, {});
    expect(open.map((x) => x._id)).toEqual([e2]);

    const id = await insertTx(t, a);
    await asA.mutation(api.envelopes.addTransactions, { envelopeId: e1, transactionIds: [id] });
    await asA.mutation(api.envelopes.update, { envelopeId: e1, name: "A2", typeName: "Outro" });
    const view = await asA.query(api.envelopes.get, { envelopeId: e1 });
    expect(view.envelope).toMatchObject({ name: "A2", typeName: "Outro", status: "closed", netCents: 1000 });

    await asA.mutation(api.envelopes.reopen, { envelopeId: e1 });
    open = await asA.query(api.envelopes.listOpen, {});
    expect(open).toHaveLength(2);
  });

  test("descrição opcional: cria, aparece nas listas, edita e limpa", async () => {
    const { asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, {
      name: "Saída 13/12",
      description: " bar com João e Ana, depois pizza ",
      typeName: "Saída",
      date: DEC_13_2025,
    });
    expect((await asA.query(api.envelopes.get, { envelopeId })).envelope.description).toBe(
      "bar com João e Ana, depois pizza",
    );
    expect((await asA.query(api.envelopes.listOpen, {}))[0].description).toBe("bar com João e Ana, depois pizza");
    const [byYear] = await asA.query(api.envelopes.listByYear, { year: 2025 });
    expect(byYear.description).toBe("bar com João e Ana, depois pizza");
    const [byType] = await asA.query(api.envelopes.listByTypeAndYear, { typeId: byYear.typeId, year: 2025 });
    expect(byType.description).toBe("bar com João e Ana, depois pizza");

    await asA.mutation(api.envelopes.update, { envelopeId, description: "só o bar" });
    expect((await asA.query(api.envelopes.get, { envelopeId })).envelope.description).toBe("só o bar");
    await asA.mutation(api.envelopes.update, { envelopeId, name: "Saída" });
    expect((await asA.query(api.envelopes.get, { envelopeId })).envelope.description).toBe("só o bar");
    await asA.mutation(api.envelopes.update, { envelopeId, description: null });
    expect((await asA.query(api.envelopes.get, { envelopeId })).envelope.description).toBeUndefined();
  });

  test("apagar envelope desvincula os lançamentos e não os apaga", async () => {
    const { t, a, asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, { name: "A", typeName: "T", date: DEC_13_2025 });
    const id = await insertTx(t, a);
    const parts = await insertInstallments(t, a, "g", 2, 500);
    await asA.mutation(api.envelopes.addTransactions, { envelopeId, transactionIds: [id, parts[0]] });

    const r = await asA.mutation(api.envelopes.remove, { envelopeId });
    expect(r.unlinked).toBe(3);
    expect(await t.run((c) => c.db.get(envelopeId))).toBeNull();
    for (const x of [id, ...parts]) {
      const doc = await t.run((c) => c.db.get(x));
      expect(doc).not.toBeNull();
      expect(doc.envelopeId).toBeUndefined();
    }
  });

  test("tipo arquivado não pode receber envelope novo por id", async () => {
    const { asA } = await setup();
    const typeId = await asA.mutation(api.envelopes.createType, { name: "Velho" });
    await asA.mutation(api.envelopes.updateType, { typeId, isArchived: true });
    await expect(
      asA.mutation(api.envelopes.create, { name: "X", typeId, date: DEC_13_2025 }),
    ).rejects.toThrow();
  });
});

describe("ano pela data do envelope", () => {
  test("envelope de dezembro com parcelas no ano seguinte conta inteiro no ano da data", async () => {
    const { t, a, asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, {
      name: "Réveillon",
      typeName: "Viagem",
      date: DEC_13_2025,
    });
    const parts = await insertInstallments(t, a, "g", 4, 2500);
    await asA.mutation(api.envelopes.addTransactions, { envelopeId, transactionIds: [parts[0]] });

    const y2025 = await asA.query(api.envelopes.listByYear, { year: 2025 });
    const y2026 = await asA.query(api.envelopes.listByYear, { year: 2026 });
    expect(y2025.map((x) => x._id)).toEqual([envelopeId]);
    expect(y2025[0].netCents).toBe(10000);
    expect(y2026).toEqual([]);

    const s2026 = await asA.query(api.envelopes.yearSummary, { year: 2026 });
    expect(s2026.envelopeCount).toBe(0);
  });

  test("ano usa o fuso de São Paulo e muda ao editar a data", async () => {
    const { asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, {
      name: "Virada",
      typeName: "Festa",
      date: Date.UTC(2026, 0, 1, 1),
    });
    expect((await asA.query(api.envelopes.get, { envelopeId })).envelope.year).toBe(2025);
    await asA.mutation(api.envelopes.update, { envelopeId, date: JAN_10_2026 });
    expect((await asA.query(api.envelopes.listByYear, { year: 2026 })).map((x) => x._id)).toEqual([envelopeId]);
  });
});

describe("resumo anual por tipo", () => {
  test("contagem, total, média, maior e abertos por tipo; lista do tipo mais recente primeiro", async () => {
    const { t, a, asA } = await setup();
    const mk = async (name, typeName, date, cents, income = 0) => {
      const id = await asA.mutation(api.envelopes.create, { name, typeName, date });
      const ids = [await insertTx(t, a, { amountCents: cents })];
      if (income) ids.push(await insertTx(t, a, { type: "income", amountCents: income }));
      await asA.mutation(api.envelopes.addTransactions, { envelopeId: id, transactionIds: ids });
      return id;
    };
    const s1 = await mk("Saída 1", "Saída", Date.UTC(2025, 2, 1, 15), 10000);
    const s2 = await mk("Saída 2", "Saída", Date.UTC(2025, 5, 1, 15), 30000, 5000);
    const s3 = await mk("Saída 3", "Saída", Date.UTC(2025, 8, 1, 15), 5000);
    await mk("Praia", "Viagem", Date.UTC(2025, 0, 20, 15), 100000);
    await mk("Saída antiga", "Saída", Date.UTC(2024, 5, 1, 15), 99999);
    await asA.mutation(api.envelopes.close, { envelopeId: s1 });
    await asA.mutation(api.envelopes.close, { envelopeId: s2 });

    const summary = await asA.query(api.envelopes.yearSummary, { year: 2025 });
    expect(summary).toMatchObject({ year: 2025, envelopeCount: 4, netCents: 140000, openCount: 2 });
    const saida = summary.types.find((x) => x.typeName === "Saída");
    expect(saida).toMatchObject({
      envelopeCount: 3,
      netCents: 40000,
      averageNetCents: 13333,
      openCount: 1,
    });
    expect(saida.largest).toMatchObject({ envelopeId: s2, name: "Saída 2", netCents: 25000 });
    expect(summary.types[0].typeName).toBe("Viagem");

    const list = await asA.query(api.envelopes.listByTypeAndYear, { typeId: saida.typeId, year: 2025 });
    expect(list.map((x) => x._id)).toEqual([s3, s2, s1]);
    expect(list.map((x) => x.netCents)).toEqual([5000, 25000, 10000]);
  });
});

describe("criar lançamento já no envelope", () => {
  const base = {
    type: "expense",
    name: "Jantar",
    amountCents: 9000,
    date: DEC_13_2025,
    status: "paid",
    isCredit: false,
    isRecurring: false,
    includeInStats: true,
  };

  test("à vista e parcelado entram no envelope (todas as parcelas)", async () => {
    const { t, asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, { name: "A", typeName: "T", date: DEC_13_2025 });
    await asA.mutation(api.transactions.addTransaction, { ...base, envelopeId });
    await asA.mutation(api.transactions.addTransaction, { ...base, name: "Hotel", amountCents: 30000, installments: 3, envelopeId });
    const view = await asA.query(api.envelopes.get, { envelopeId });
    expect(view.transactions).toHaveLength(4);
    expect(view.totals.expenseCents).toBe(39000);
  });

  test("recorrente com envelope é recusado e nada é criado", async () => {
    const { t, asA } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, { name: "A", typeName: "T", date: DEC_13_2025 });
    await expect(
      asA.mutation(api.transactions.addTransaction, { ...base, isRecurring: true, envelopeId }),
    ).rejects.toThrow(/recorrente/i);
    expect(await t.run((c) => c.db.query("transactions").collect())).toHaveLength(0);
  });

  test("envelope de outro usuário é recusado", async () => {
    const { asA, asB } = await setup();
    const envelopeId = await asA.mutation(api.envelopes.create, { name: "A", typeName: "T", date: DEC_13_2025 });
    await expect(
      asB.mutation(api.transactions.addTransaction, { ...base, envelopeId }),
    ).rejects.toThrow();
  });
});

describe("isolamento entre usuários", () => {
  test("B não vê, edita, apaga nem vincula no envelope de A; nem põe lançamento de A no próprio", async () => {
    const { t, a, b, asA, asB } = await setup();
    const typeId = await asA.mutation(api.envelopes.createType, { name: "T" });
    const envelopeId = await asA.mutation(api.envelopes.create, { name: "A", typeId, date: DEC_13_2025 });
    const txA = await insertTx(t, a);
    const txB = await insertTx(t, b);
    await asA.mutation(api.envelopes.addTransactions, { envelopeId, transactionIds: [txA] });

    await expect(asB.query(api.envelopes.get, { envelopeId })).rejects.toThrow();
    await expect(asB.mutation(api.envelopes.update, { envelopeId, name: "x" })).rejects.toThrow();
    await expect(asB.mutation(api.envelopes.close, { envelopeId })).rejects.toThrow();
    await expect(asB.mutation(api.envelopes.remove, { envelopeId })).rejects.toThrow();
    await expect(
      asB.mutation(api.envelopes.addTransactions, { envelopeId, transactionIds: [txB] }),
    ).rejects.toThrow();
    await expect(asB.mutation(api.envelopes.removeTransaction, { transactionId: txA })).rejects.toThrow();
    await expect(asB.mutation(api.envelopes.updateType, { typeId, name: "x" })).rejects.toThrow();
    await expect(
      asB.mutation(api.envelopes.create, { name: "B", typeId, date: DEC_13_2025 }),
    ).rejects.toThrow();

    const own = await asB.mutation(api.envelopes.create, { name: "B", typeName: "T", date: DEC_13_2025 });
    await expect(
      asA.mutation(api.envelopes.addTransactions, { envelopeId, transactionIds: [txB] }),
    ).rejects.toThrow();
    await expect(
      asB.mutation(api.envelopes.addTransactions, { envelopeId: own, transactionIds: [txA] }),
    ).rejects.toThrow();

    expect(await asB.query(api.envelopes.listTypes, {})).toHaveLength(1);
    expect(await asB.query(api.envelopes.listOpen, {})).toHaveLength(1);
    expect((await asB.query(api.envelopes.yearSummary, { year: 2025 })).netCents).toBe(0);
    expect(await envelopeOf(t, txA)).toBe(envelopeId);
  });
});

describe("listagem do mês", () => {
  test("lançamento num envelope traz o nome do envelope", async () => {
    const { t, a, asA } = await setup();
    const inside = await insertTx(t, a, { name: "Bar" });
    await insertTx(t, a, { name: "Mercado" });
    const envelopeId = await asA.mutation(api.envelopes.create, {
      name: "Saída 13/12",
      typeName: "Saída com amigos",
      date: DEC_13_2025,
      transactionIds: [inside],
    });

    const list = await asA.query(api.transactions.listByPeriod, { month: 12, year: 2025 });
    const byName = Object.fromEntries(list.map((x) => [x.name, x.envelope]));
    expect(byName.Bar).toEqual({ _id: envelopeId, name: "Saída 13/12" });
    expect(byName.Mercado).toBeNull();
  });
});
