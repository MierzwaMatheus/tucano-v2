// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import {
  getInvoiceForUser,
  payInvoiceWithAmountForUser,
} from "../../convex/invoices";
import {
  addTransactionForUser,
  summarizeForUser,
} from "../../convex/transactions";
import { getDashboardDataForUser } from "../../convex/dashboard";
import { addMonths, competenceFor } from "../../convex/lib/period";

const modules = import.meta.glob("../../convex/**/*.ts");
const NOW = Date.now();
const CURRENT = competenceFor(NOW);

async function setup() {
  const t = convexTest(schema, modules);
  const userId = await t.run((c) => c.db.insert("users", { email: "a@a.com" }));
  const cardId = await t.run((c) =>
    c.db.insert("creditCards", {
      userId, name: "C6", closingDay: 10, paymentDay: 20, isEnabled: true, createdAt: 1,
    }),
  );
  const tx = (period, amountCents, extra = {}) =>
    t.run((c) =>
      c.db.insert("transactions", {
        userId, type: "expense", name: "Compra", amountCents, date: NOW, status: "pending",
        isCredit: true, creditCardId: cardId, isRecurring: false, includeInStats: true,
        competenceMonth: period.month, competenceYear: period.year, createdAt: 1, ...extra,
      }),
    );
  return { t, userId, cardId, tx };
}

describe("fatura coberta por estorno", () => {
  test("é quitada com zero e não aceita um segundo pagamento", async () => {
    const { t, userId, cardId, tx } = await setup();
    const id = await tx(CURRENT, 5000);
    await tx(CURRENT, 5000, { type: "income" });
    const args = { cardId, ...CURRENT };
    const invoice = () => t.run((c) => getInvoiceForUser(c, userId, args));
    expect(await invoice()).toMatchObject({ isCoveredByRefund: true, remainingCents: 0 });
    const paid = await t.run((c) => payInvoiceWithAmountForUser(c, userId, args));
    expect(paid).toMatchObject({ amountCents: 0, count: 2, settled: true });
    expect((await t.run((c) => c.db.get(id))).status).toBe("paid");
    expect((await invoice()).isCoveredByRefund).toBe(false);
    await expect(
      t.run((c) => payInvoiceWithAmountForUser(c, userId, args)),
    ).rejects.toThrow("nada a pagar");
  });
});

test("pagamento parcial sai do a pagar e do saldo, sem mudar o previsto", async () => {
  const { t, userId, cardId, tx } = await setup();
  await tx(CURRENT, 10000);
  await t.run((c) =>
    payInvoiceWithAmountForUser(c, userId, { cardId, ...CURRENT, amountCents: 4000 }),
  );
  expect(await t.run((c) => summarizeForUser(c, userId, CURRENT))).toMatchObject({
    totalExpense: 10000, paid: 4000, pending: 6000, balance: -4000, forecast: -10000,
  });
  const board = await t.run((c) => getDashboardDataForUser(c, userId, CURRENT));
  expect(board.overview.currentMonth).toMatchObject({ pending: 6000, balance: -4000 });
});

test("recorrência pedida para outro mês começa nele", async () => {
  const { t, userId, cardId } = await setup();
  const competence = addMonths(CURRENT, 2);
  const add = (extra) =>
    t.run((c) =>
      addTransactionForUser(
        c, userId,
        {
          type: "expense", name: "Internet", amountCents: 100, date: NOW, status: "pending",
          isCredit: false, isRecurring: true, includeInStats: true, ...extra,
        },
        { competence },
      ),
    );
  for (const ruleId of [await add({}), await add({ isCredit: true, creditCardId: cardId })])
    expect(await t.run((c) => c.db.get(ruleId))).toMatchObject({
      startMonth: competence.month, startYear: competence.year,
    });
});

test("migração usa o valor mais comum e protege todos os meses diferentes", async () => {
  const { t, tx } = await setup();
  const amounts = [900, 1000, 1000, 1000, 1500, 1600];
  for (const [i, amount] of amounts.entries())
    await tx(addMonths(CURRENT, i), amount, {
      isCredit: false, creditCardId: undefined, isRecurring: true, recurringGroupId: "g1",
    });
  const preview = await t.action(internal.recurringMigration.migrateAll, {});
  expect(preview.series[0].amount).toBe(10);
  expect(await t.run((c) => c.db.query("recurringRules").collect())).toHaveLength(0);
  await t.action(internal.recurringMigration.migrateAll, { dryRun: false });
  const rows = await t.run((c) => c.db.query("transactions").collect());
  expect(rows.filter((r) => r.isRuleOverride).map((r) => r.amountCents)).toEqual([900, 1500, 1600]);
});
