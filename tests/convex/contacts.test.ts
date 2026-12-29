// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, describe } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";

import { asGateKeyUser } from "./gatekeyFake";
const modules = import.meta.glob("../../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const [a, b] = await t.run(async (c) => [
    await c.db.insert("users", { email: "a@test.com" }),
    await c.db.insert("users", { email: "b@test.com" }),
  ]);
  return {
    t,
    a,
    b,
    asA: await asGateKeyUser(t, a),
    asB: await asGateKeyUser(t, b),
  };
}

function tx(userId, contactId, overrides = {}) {
  return {
    userId,
    contactId,
    type: "expense",
    name: "Item",
    amountCents: 1000,
    date: Date.now(),
    status: "pending",
    isCredit: false,
    isRecurring: false,
    includeInStats: true,
    competenceMonth: 3,
    competenceYear: 2026,
    createdAt: Date.now(),
    ...overrides,
  };
}

describe("contacts", () => {
  test("cria, lista, edita e desativa", async () => {
    const { asA } = await setup();
    const id = await asA.mutation(api.contacts.create, {
      name: " João ",
      pixKey: "52998224725",
      pixKeyType: "cpf",
    });
    let list = await asA.query(api.contacts.list, {});
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe("João");

    await asA.mutation(api.contacts.update, {
      id,
      pixKey: null,
      pixKeyType: null,
    });
    list = await asA.query(api.contacts.list, {});
    expect(list[0].pixKey).toBeUndefined();

    await asA.mutation(api.contacts.disable, { id });
    expect(await asA.query(api.contacts.list, {})).toHaveLength(0);
  });

  test("não deixa outro usuário mexer no contato", async () => {
    const { asA, asB } = await setup();
    const id = await asA.mutation(api.contacts.create, { name: "João" });
    await expect(
      asB.mutation(api.contacts.update, { id, name: "X" }),
    ).rejects.toThrow();
    await expect(asB.mutation(api.contacts.disable, { id })).rejects.toThrow();
    const pending = await asB.query(api.contacts.listPending, {
      contactId: id,
    });
    expect(pending.expenses).toHaveLength(0);
  });

  test("listPending só traz pendentes do contato, em todos os meses", async () => {
    const { t, a, asA } = await setup();
    const joao = await asA.mutation(api.contacts.create, { name: "João" });
    const maria = await asA.mutation(api.contacts.create, { name: "Maria" });
    await t.run(async (c) => {
      await c.db.insert("transactions", tx(a, joao, { amountCents: 1000 }));
      await c.db.insert(
        "transactions",
        tx(a, joao, { amountCents: 2500, competenceMonth: 7 }),
      );
      await c.db.insert("transactions", tx(a, joao, { status: "paid" }));
      await c.db.insert("transactions", tx(a, joao, { type: "income" }));
      await c.db.insert("transactions", tx(a, maria));
    });

    const pending = await asA.query(api.contacts.listPending, {
      contactId: joao,
    });
    expect(pending.expenses).toHaveLength(2);
    expect(pending.incomes).toHaveLength(1);

    const list = await asA.query(api.contacts.list, {});
    const j = list.find((c) => c.name === "João");
    expect(j.pendingExpenseCents).toBe(3500);
    expect(j.pendingExpenseCount).toBe(2);
    expect(j.periodExpenseCents).toBe(3500);

    // período atual = até o mês informado (atrasados entram, futuros não)
    const ate = await asA.query(api.contacts.list, {
      upToMonth: 5,
      upToYear: 2026,
    });
    const j2 = ate.find((c) => c.name === "João");
    expect(j2.pendingExpenseCents).toBe(3500);
    expect(j2.periodExpenseCents).toBe(1000);
    expect(j2.periodExpenseCount).toBe(1);
  });
});

describe("transactions com contato", () => {
  test("addTransaction vincula contato e recusa contato de outro usuário", async () => {
    const { asA, asB } = await setup();
    const id = await asA.mutation(api.contacts.create, { name: "João" });
    await asA.mutation(api.transactions.addTransaction, {
      type: "expense",
      name: "Almoço",
      amountCents: 4000,
      date: new Date(2026, 2, 10, 12).getTime(),
      status: "pending",
      isCredit: false,
      isRecurring: false,
      includeInStats: true,
      contactId: id,
    });
    const pending = await asA.query(api.contacts.listPending, {
      contactId: id,
    });
    expect(pending.expenses[0].name).toBe("Almoço");

    await expect(
      asB.mutation(api.transactions.addTransaction, {
        type: "expense",
        name: "X",
        amountCents: 100,
        date: Date.now(),
        status: "pending",
        isCredit: false,
        isRecurring: false,
        includeInStats: true,
        contactId: id,
      }),
    ).rejects.toThrow();
  });

  test("editTransaction troca e remove contato", async () => {
    const { t, a, asA } = await setup();
    const id = await asA.mutation(api.contacts.create, { name: "João" });
    const txId = await t.run((c) =>
      c.db.insert("transactions", tx(a, undefined)),
    );
    await asA.mutation(api.transactions.editTransaction, {
      id: txId,
      contactId: id,
    });
    expect((await t.run((c) => c.db.get(txId))).contactId).toBe(id);
    await asA.mutation(api.transactions.editTransaction, {
      id: txId,
      contactId: null,
    });
    expect((await t.run((c) => c.db.get(txId))).contactId).toBeUndefined();
  });

  test("editTransaction aplica o contato a toda a série recorrente ou parcelada", async () => {
    const { t, a, asA } = await setup();
    const joao = await asA.mutation(api.contacts.create, { name: "João" });
    const maria = await asA.mutation(api.contacts.create, { name: "Maria" });
    const ids = await t.run(async (c) => {
      const out = [];
      for (const m of [1, 2, 3]) {
        out.push(
          await c.db.insert(
            "transactions",
            tx(a, undefined, {
              recurringGroupId: "g1",
              isRecurring: true,
              competenceMonth: m,
            }),
          ),
        );
      }
      out.push(
        await c.db.insert(
          "transactions",
          tx(a, undefined, { recurringGroupId: "g2" }),
        ),
      );
      return out;
    });

    await asA.mutation(api.transactions.editTransaction, {
      id: ids[1],
      contactId: joao,
    });
    const contatos = async () =>
      t.run(async (c) =>
        Promise.all(
          ids.map(async (i) => (await c.db.get(i)).contactId ?? null),
        ),
      );
    expect(await contatos()).toEqual([joao, joao, joao, null]);

    await asA.mutation(api.transactions.editTransaction, {
      id: ids[0],
      contactId: maria,
    });
    expect(await contatos()).toEqual([maria, maria, maria, null]);

    await asA.mutation(api.transactions.editTransaction, {
      id: ids[2],
      contactId: null,
    });
    expect(await contatos()).toEqual([null, null, null, null]);

    // editar só o nome não mexe nas outras ocorrências
    await asA.mutation(api.transactions.editTransaction, {
      id: ids[0],
      name: "Novo",
    });
    expect((await t.run((c) => c.db.get(ids[1]))).name).toBe("Item");
  });

  test("markManyPaid paga todas e recusa transação de outro usuário", async () => {
    const { t, a, b, asA } = await setup();
    const ids = await t.run(async (c) => [
      await c.db.insert("transactions", tx(a, undefined)),
      await c.db.insert("transactions", tx(a, undefined)),
    ]);
    const foreign = await t.run((c) =>
      c.db.insert("transactions", tx(b, undefined)),
    );

    await expect(
      asA.mutation(api.transactions.markManyPaid, { ids: [ids[0], foreign] }),
    ).rejects.toThrow();
    expect((await t.run((c) => c.db.get(ids[0]))).status).toBe("pending");

    const res = await asA.mutation(api.transactions.markManyPaid, { ids });
    expect(res.count).toBe(2);
    for (const id of ids) {
      expect((await t.run((c) => c.db.get(id))).status).toBe("paid");
    }
  });
});
