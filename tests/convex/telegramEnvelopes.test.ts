// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import * as useCases from "../../convex/telegramUseCases";
import { validateActionParams } from "../../convex/aiAgent";

const modules = import.meta.glob("../../convex/**/*.ts");

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "tg@test.dev", telegramId: "1" }));
  const run = (fn) =>
    t.run((c) => fn({ runQuery: c.runQuery.bind(c), runMutation: c.runMutation.bind(c) }));
  return { t, userId, run };
}

describe("envelopes no bot do Telegram", () => {
  test("cria, lista e mostra envelope", async () => {
    const { userId, run } = await setup();
    expect(await run((ctx) => useCases.executeEnvelopeListOpen(ctx, userId))).toBe("Nenhum envelope aberto.");
    const created = await run((ctx) =>
      useCases.executeEnvelopeCreate(ctx, userId, { name: "Saída 13/12", typeName: "Saída com amigos" }),
    );
    expect(created).toMatch(/criado.*tipo novo/);
    expect(await run((ctx) => useCases.executeEnvelopeListOpen(ctx, userId))).toMatch(/Saída 13\/12 \(Saída com amigos\)/);
    expect(await run((ctx) => useCases.executeEnvelopeShow(ctx, userId, "saída"))).toMatch(/Sem lançamentos/);
  });

  test("lançamento sem envelope não vincula e sem sugestão não pergunta nada", async () => {
    const { t, userId, run } = await setup();
    await run((ctx) => useCases.executeEnvelopeCreate(ctx, userId, { name: "Natal", typeName: "Natal" }));
    const msg = await run((ctx) =>
      useCases.executeTransactionAdd(ctx, userId, { type: "expense", amountCents: 5000, name: "Mercado" }),
    );
    expect(msg).toBe("despesa de R$ 50.00 adicionada!");
    const txs = await t.run((c) => c.db.query("transactions").collect());
    expect(txs[0].envelopeId).toBeUndefined();
  });

  test("sugestão só pergunta; o sim acrescenta o último lançamento", async () => {
    const { t, userId, run } = await setup();
    await run((ctx) => useCases.executeEnvelopeCreate(ctx, userId, { name: "Saída 13/12", typeName: "Saída" }));
    const msg = await run((ctx) =>
      useCases.executeTransactionAdd(ctx, userId, {
        type: "expense", amountCents: 4590, name: "Uber", suggestEnvelope: "Saída 13/12",
      }),
    );
    expect(msg).toMatch(/Acrescento nele\?/);
    expect((await t.run((c) => c.db.query("transactions").collect()))[0].envelopeId).toBeUndefined();
    const linked = await run((ctx) => useCases.executeEnvelopeLinkLast(ctx, userId, "Saída 13/12"));
    expect(linked).toMatch(/Acrescentado no envelope "Saída 13\/12"/);
    expect((await t.run((c) => c.db.query("transactions").collect()))[0].envelopeId).toBeDefined();
    expect(await run((ctx) => useCases.executeEnvelopeShow(ctx, userId, "Saída"))).toMatch(/Líquido: R\$ 45.90/);
  });

  test("usuário citou o envelope: lança já vinculado, parcelado no cartão entra inteiro", async () => {
    const { t, userId, run } = await setup();
    await t.run((c) =>
      c.db.insert("creditCards", { userId, name: "Nubank", closingDay: 10, paymentDay: 17, isEnabled: true, createdAt: 1 }),
    );
    await run((ctx) => useCases.executeEnvelopeCreate(ctx, userId, { name: "Viagem", typeName: "Viagem" }));
    const msg = await run((ctx) =>
      useCases.executeTransactionAddCredit(ctx, userId, {
        type: "expense", amountCents: 30000, name: "Hotel", cardName: "Nubank", installments: 3, envelopeName: "Viagem",
      }),
    );
    expect(msg).toMatch(/Acrescentado no envelope "Viagem"/);
    const txs = await t.run((c) => c.db.query("transactions").collect());
    expect(txs).toHaveLength(3);
    expect(txs.every((x) => x.envelopeId)).toBe(true);
  });

  test("envelope inexistente não lança nada", async () => {
    const { t, userId, run } = await setup();
    const msg = await run((ctx) =>
      useCases.executeTransactionAdd(ctx, userId, { type: "expense", amountCents: 100, name: "X", envelopeName: "Páscoa" }),
    );
    expect(msg).toMatch(/Nada foi lançado/);
    expect(await t.run((c) => c.db.query("transactions").collect())).toHaveLength(0);
  });

  test("link do último sem lançamento recente avisa", async () => {
    const { userId, run } = await setup();
    await run((ctx) => useCases.executeEnvelopeCreate(ctx, userId, { name: "Natal", typeName: "Natal" }));
    expect(await run((ctx) => useCases.executeEnvelopeLinkLast(ctx, userId, "Natal"))).toMatch(/Não achei um lançamento recente/);
  });

  test("fechar e reabrir", async () => {
    const { userId, run } = await setup();
    await run((ctx) => useCases.executeEnvelopeCreate(ctx, userId, { name: "Natal", typeName: "Natal" }));
    expect(await run((ctx) => useCases.executeEnvelopeSetStatus(ctx, userId, "Natal", "closed"))).toMatch(/fechado/);
    expect(await run((ctx) => useCases.executeEnvelopeListOpen(ctx, userId))).toBe("Nenhum envelope aberto.");
    expect(await run((ctx) => useCases.executeEnvelopeSetStatus(ctx, userId, "Natal", "open"))).toMatch(/reaberto/);
  });

  test("validação dos params das ações de envelope", () => {
    expect(() => validateActionParams("envelope_create", { name: "A" })).toThrow();
    expect(() => validateActionParams("envelope_show", {})).toThrow();
    expect(() => validateActionParams("envelope_link_last", { envelopeName: "A" })).not.toThrow();
  });
});
