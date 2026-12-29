// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

let data: Record<string, unknown> = {};
vi.mock("convex/react", () => ({
  useQuery: (ref, args) => (args === "skip" ? undefined : data[getFunctionName(ref)]),
  useMutation: () => async () => ({}),
}));

import { CardForm } from "../../src/components/cards/CardForm";
import { PaymentForm } from "../../src/components/cards/PaymentForm";
import { parseCardDay, pluralize } from "../../src/lib/invoices";
import { CardsPage, disableMessage } from "../../src/pages/CardsPage";

const render = (node) => renderToStaticMarkup(node).replace(/\u00a0/g, " ");

function invoice(extra = {}) {
  return {
    month: 12, year: 2026, totalCents: 10000, paidCents: 4000, remainingCents: 6000,
    closingDate: Date.UTC(2026, 11, 10, 15), dueDate: Date.UTC(2026, 11, 20, 15),
    status: "partial", isOverdue: false, itemCount: 1, ...extra,
  };
}

function card(extra = {}) {
  return {
    _id: "c1", name: "Nubank", color: "#8b5cf6", closingDay: 10, paymentDay: 20, isEnabled: true,
    creditLimitCents: 100000, usedLimitCents: 6000, availableLimitCents: 94000, owedCents: 6000,
    current: invoice({ month: 1, year: 2027, totalCents: 0 }), next: invoice({ month: 2, year: 2027 }),
    focus: invoice(), payableCount: 1, ...extra,
  };
}

function detail(extra = {}) {
  return {
    ...invoice(), card: { _id: "c1", name: "Nubank", isEnabled: true },
    items: [
      { _id: "t1", name: "Geladeira", type: "expense", amountCents: 10000, status: "pending", date: Date.UTC(2026, 11, 1, 15), installmentNumber: 2, totalInstallments: 3 },
      { _id: "t2", name: "Devolução", type: "income", amountCents: 500, status: "pending", date: Date.UTC(2026, 11, 2, 15) },
    ],
    payments: [{ _id: "p1", amountCents: 4000, paidAt: Date.UTC(2026, 11, 12, 15), canUndo: true }],
    ...extra,
  };
}

beforeEach(() => {
  data = {};
});

describe("tela de cartões", () => {
  test("carregando e vazio", () => {
    expect(render(<CardsPage />)).toContain("Carregando cartões");
    data = { "invoices:cardSummaries": [] };
    const out = render(<CardsPage />);
    expect(out).toContain("Nenhum cartão ativo");
    expect(out).toContain("0 cartões");
  });

  test("cartão mostra fatura, vencimento, situação e limite; único cartão já abre a fatura que importa", () => {
    data = {
      "invoices:cardSummaries": [card()],
      "invoices:detail": detail(),
      "invoices:listPayable": [invoice(), invoice({ month: 6, remainingCents: 1000 })],
    };
    const out = render(<CardsPage />);
    for (const text of [
      "1 cartão", "Fatura de Dezembro 2026", "Vence em 20/12/2026", "Paga em parte", "Usado: R$ 60,00",
      "Disponível: R$ 940,00", "Editar Nubank", "Falta pagar", "Pagar fatura", "Parcela 2 de 3", "Estorno",
      "-R$ 5,00", "Pagamentos feitos", "Desfazer", "Junho 2026 · R$ 10,00",
    ])
      expect(out).toContain(text);
  });

  test("sem limite não mostra disponível; plural correto", () => {
    data = {
      "invoices:cardSummaries": [
        card({ creditLimitCents: null, availableLimitCents: null }),
        card({ _id: "c2", name: "Inter", creditLimitCents: null, availableLimitCents: null }),
      ],
    };
    const out = render(<CardsPage />);
    expect(out).toContain("2 cartões");
    expect(out).not.toContain("Disponível");
  });

  test("desativado com valor em aberto continua visível; quitado vai para Desativados", () => {
    data = {
      "invoices:cardSummaries": [
        card({ isEnabled: false }),
        card({ _id: "c2", name: "Inter", isEnabled: false, owedCents: 0 }),
      ],
    };
    const out = render(<CardsPage />);
    expect(out).toContain("Desativado · falta quitar");
    expect(out).toContain("Reativar Nubank");
    expect(out.indexOf("Reativar Inter")).toBeGreaterThan(out.indexOf("Desativados"));
  });

  test("fatura vazia tem aviso e não oferece pagamento", () => {
    data = {
      "invoices:cardSummaries": [card()],
      "invoices:detail": detail({ items: [], payments: [], itemCount: 0, remainingCents: 0 }),
    };
    const out = render(<CardsPage />);
    expect(out).toContain("Nenhum lançamento nesta fatura");
    expect(out).not.toContain("Pagar fatura");
  });
});

describe("formulários", () => {
  test("editar vem preenchido e avisa que datas valem para compras novas", () => {
    const out = render(<CardForm card={card()} onDone={() => {}} />);
    expect(out).toContain('value="Nubank"');
    expect(out).toContain('value="1.000,00"');
    expect(out).toContain("vale só para compras novas");
    expect(render(<CardForm onDone={() => {}} />)).not.toContain("vale só para compras novas");
  });

  test("pagamento começa com o que falta", () => {
    expect(render(<PaymentForm invoice={detail()} onPaid={() => {}} />)).toContain('value="60,00"');
  });

  test("dias de 1 a 31, plural e aviso de remoção", () => {
    expect(["0", "1", "31", "32", "", "1.5"].map(parseCardDay)).toEqual([null, 1, 31, null, null, null]);
    expect(pluralize(1, "cartão", "cartões")).toBe("1 cartão");
    expect(disableMessage(card()).replace(/\u00a0/g, " ")).toContain("falta pagar R$ 60,00");
    expect(disableMessage(card({ owedCents: 0 }))).not.toContain("falta");
  });
});
