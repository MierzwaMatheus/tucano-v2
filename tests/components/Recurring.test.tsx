// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

let data: Record<string, unknown> = {};
vi.mock("convex/react", () => ({
  useQuery: (ref, args) => (args === "skip" ? undefined : data[getFunctionName(ref)]),
  useMutation: () => async () => ({}),
}));

import { FinancePage } from "../../src/pages/FinancePage";
import { RecurringErrorBoundary, RecurringPage } from "../../src/pages/RecurringPage";
import { RecurringForm } from "../../src/components/recurring/RecurringForm";
import { RecurringHistory } from "../../src/components/recurring/RecurringHistory";
import { RecurringActionDialog } from "../../src/components/recurring/RecurringActionDialog";
import { currentMonth, describeChange, monthName, monthOptions } from "../../src/lib/recurring";

const render = (node) =>
  renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>).replace(/\u00a0/g, " ");
const total = (monthlyCents) => ({ count: 1, monthlyCents, yearlyCents: monthlyCents * 12 });
const rule = (extra = {}) => ({
  _id: "r1", type: "expense", name: "Netflix", amountCents: 5500, isSubscription: true, includeInStats: true,
  dueDay: 10, status: "active", situation: "active", start: { month: 1, year: 2025 }, end: null,
  card: { _id: "c1", name: "Nubank" }, category: null, contact: null, upcomingAmount: null,
  next: { month: 1, year: 2027, amountCents: 5500, dueDate: Date.UTC(2027, 0, 12, 15) }, ...extra,
});

beforeEach(() => {
  data = {};
});

describe("tela de assinaturas e contas fixas", () => {
  test("carregando, vazio e erro", () => {
    expect(render(<RecurringPage />)).toContain('aria-label="Carregando"');
    data["recurring:list"] = { rules: [], totals: {} };
    expect(render(<RecurringPage />)).toContain("Nada se repete por aqui ainda");
    const failed = new RecurringErrorBoundary({ children: null });
    failed.state = RecurringErrorBoundary.getDerivedStateFromError();
    expect(render(failed.render())).toContain("Tentar de novo");
  });

  test("totais, próximo vencimento, cartão e situação", () => {
    data["recurring:list"] = {
      rules: [rule(), rule({ _id: "r2", name: "Academia", situation: "paused", next: null })],
      totals: { subscriptions: total(5500), fixedBills: total(20000), expenses: total(25500), income: total(0) },
    };
    const out = render(<RecurringPage />);
    for (const text of ["R$ 255,00", "R$ 3.060,00", "Netflix", "12/01/2027", "Nubank", "Ativa", "Pausada"])
      expect(out).toContain(text);
  });

  test("entrada pela Visão", () => {
    expect(render(<FinancePage />)).toContain('href="/recurring"');
  });

  test("alterar pergunta o mês, com o atual por padrão", () => {
    const out = render(<RecurringForm rule={rule()} onSaved={() => {}} />);
    expect(out).toContain("A partir de qual mês?");
    expect(out).toMatch(new RegExp(`selected=""[^>]*>${monthName(currentMonth())}`));
    expect(monthOptions({ month: 1, year: 2020 })).toHaveLength(12);
  });

  test("cancelar explica o efeito", () => {
    const out = render(<RecurringActionDialog rule={rule()} action="cancel" onDone={() => {}} />);
    expect(out).toContain("serão apagados. O que já foi pago continua");
  });

  test("histórico mostra o reajuste em reais", () => {
    const change = { _id: "h1", field: "amountCents", before: "5500", after: "6000", from: { month: 3, year: 2027 }, createdAt: 1 };
    data["recurring:get"] = { rule: rule(), changes: [change], occurrences: [] };
    expect(render(<RecurringHistory ruleId="r1" />)).toContain("R$ 55,00 → R$ 60,00, a partir de março de 2027");
    expect(describeChange({ ...change, field: "skippedMonth" }).detail).toBe("março de 2027");
  });
});
