// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

let data = {};
vi.mock("convex/react", () => ({
  useQuery: (ref, args) => (args === "skip" ? undefined : data[getFunctionName(ref)]),
  useMutation: () => async () => ({}),
}));

import { SummaryCard } from "../../src/components/SummaryCard";
import { TransactionForm } from "../../src/components/TransactionForm";
import { CompleteListForm } from "../../src/components/CompleteListForm";
import { FinancePage } from "../../src/pages/FinancePage";
import { DashboardPage } from "../../src/pages/DashboardPage";
import { emptyForm } from "../../src/lib/transactionForm";

const html = (node) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>).replace(/\u00a0/g, " ");
beforeEach(() => {
  data = {};
});

describe("previsto dentro do card Saldo", () => {
  const card = (forecast) => html(<SummaryCard label="Saldo" value={5000} color="text-accent" forecast={forecast} />);

  test("aparece quando é diferente do saldo", () => {
    expect(card(281786)).toContain("Previsto R$ 2.817,86");
    expect(card(281786)).not.toContain("text-status-error");
  });
  test("some quando é igual ou não se aplica", () => {
    expect(card(5000)).not.toContain("Previsto");
    expect(card(undefined)).not.toContain("Previsto");
  });
  test("negativo usa a cor de erro", () => {
    expect(card(-1000)).toMatch(/text-status-error[^>]*>Previsto -R\$ 10,00/);
  });

  test("a Visão segue com 4 cards e o Painel mostra a mesma linha", () => {
    data["transactions:summarize"] = {
      totalIncome: 8000, totalExpense: 1500, received: 5000, paid: 1000, toReceive: 3000, pending: 500, balance: 4000, forecast: 6500,
    };
    const finance = html(<FinancePage />);
    expect(finance.match(/data-summary-card/g)).toHaveLength(4);
    expect(finance).toContain("Previsto R$ 65,00");
    data["dashboard:getDashboardData"] = {
      overview: {
        currentMonth: { income: 8000, expense: 1500, balance: 4000, pending: 500, forecast: 6500 },
        previous3MonthsAvg: { income: 0, expense: 0, balance: 0 }, trend: { income: "up", expense: "up" },
      },
      priceEvolution: { repeatedItemsImpact: [], totalRepeatedItemsDeltaCents: 0, topIncreases: [], topDecreases: [], avgPriceHistory: [] },
      spendingByCategory: [], balanceHistory: [], recurringItems: [], averageTicketCents: 0,
    };
    const panel = html(<DashboardPage />);
    expect(panel.match(/data-summary-card/g)).toHaveLength(4);
    expect(panel).toContain("Previsto R$ 65,00");
  });
});

describe("campos do lançamento", () => {
  const render = (form = {}, props = {}) =>
    html(
      <TransactionForm
        form={{ ...emptyForm(), ...form }} setForm={() => {}} availableCategories={[]} contacts={[]}
        creditCards={[{ _id: "c", name: "Nubank" }]} onSubmit={() => {}} {...props}
      />,
    );

  test("lançamento novo: vencimento some no cartão e na recorrência", () => {
    expect(render()).toContain("Vencimento");
    expect(render({ isCredit: true })).not.toContain("transaction-due-date");
    expect(render({ isRecurring: true })).not.toContain("transaction-due-date");
  });

  test("edição mostra data e cartão, sem tipo, parcelas nem recorrência", () => {
    const out = render({ isCredit: true, creditCardId: "c" }, { isEditing: true });
    expect(out).toContain("transaction-date");
    expect(out).toContain("credit-card-select");
    expect(out).not.toContain("Tipo de transação");
    expect(out).not.toContain("installments-input");
    expect(out).not.toContain("Recorrente");
    expect(out).not.toContain("assinatura");
  });

  test("edição de parcela ou recorrência esconde data e cartão", () => {
    const out = render({ isCredit: true, creditCardId: "c" }, { isEditing: true, isGroupMember: true });
    expect(out).not.toContain("transaction-date");
    expect(out).not.toContain("credit-card-select");
    expect(out).not.toContain("Cartão de crédito");
  });

  test("cartão marcado sem escolher trava o botão", () => {
    expect(render({ name: "X", amount: "10", isCredit: true })).toMatch(/type="submit" disabled/);
  });
});

test("concluir lista pede data, categoria e cartão", () => {
  data["creditCards:list"] = [{ _id: "c", name: "Nubank" }];
  const out = html(<CompleteListForm list={{ _id: "l", month: 2, year: 2026, totalCents: 1500 }} onDone={() => {}} />);
  expect(out).toContain("Data da compra");
  expect(out).toContain("Categoria");
  expect(out).toContain("Nubank");
  expect(out).toContain("Fevereiro 2026");
});
