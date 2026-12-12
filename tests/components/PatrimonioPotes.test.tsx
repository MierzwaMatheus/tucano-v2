// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

let queryData: Record<string, unknown> = {};
vi.mock("convex/react", () => ({
  useQuery: (ref: { _name?: string }) => queryData[String(ref)],
  useMutation: () => async () => ({}),
}));
vi.mock("../../convex/_generated/api", () => ({
  api: {
    patrimonio: {
      pots: new Proxy({}, { get: (_t, key) => ({ toString: () => `pots.${String(key)}` }) }),
      netWorth: new Proxy({}, { get: (_t, key) => ({ toString: () => `netWorth.${String(key)}` }) }),
    },
  },
}));

import { PotsSection } from "../../src/components/patrimonio/PotsSection";
import { NetWorthSection } from "../../src/components/patrimonio/NetWorthSection";
import { PotCard } from "../../src/components/patrimonio/pots/PotCard";
import { WithdrawalForm } from "../../src/components/patrimonio/pots/WithdrawalForm";
import { NetWorthChart } from "../../src/components/patrimonio/pots/NetWorthChart";
import { variationSincePrevious } from "../../src/components/patrimonio/pots/NetWorthSummary";
import { waitForAmount, remainingLabel } from "../../src/components/patrimonio/pots/format";

const NOW = Date.UTC(2026, 11, 12, 15);

const pot = (extra = {}) => ({
  id: "p1", name: "Viagem", kind: "goal", status: "active", targetCents: 100000,
  balanceCents: 25000, builtMaxCents: 25000, progressPct: 25, isNextInQueue: true,
  instantWithdrawal: false, pendingMovements: [], completedAt: null, ...extra,
});

const noop = async () => true;
const card = (p) => renderToStaticMarkup(
  <ul><PotCard pot={p} nowMs={NOW} onDeposit={noop} onWithdraw={noop} onCancelWithdrawal={noop} onSetActive={() => {}} /></ul>,
);

beforeEach(() => {
  queryData = {};
});

describe("PotCard", () => {
  test("destaca o próximo da fila com barra fina e saldo", () => {
    const html = card(pot());
    expect(html).toContain("Próximo da fila");
    expect(html).toContain("border-accent");
    expect(html).toContain('aria-valuenow="25"');
    expect(html).toContain("h-1 ");
    expect(html).toMatch(/R\$\s?250,00/);
  });

  test("meta na fila oferece tornar ativa; a que não é a próxima não é destacada", () => {
    const html = card(pot({ status: "queued", isNextInQueue: false }));
    expect(html).toContain("Tornar ativa");
    expect(html).not.toContain("Próximo da fila");
  });

  test("retirada esperando aparece com prazo, motivo e cancelamento", () => {
    const html = card(pot({
      pendingMovements: [{ id: "m1", type: "withdrawal", status: "waiting", amountCents: 5000, reason: "conserto", releaseAt: NOW + 5 * 3600e3, wishId: null, confirmedAt: null, createdAt: 1 }],
    }));
    expect(html).toContain("Cancelar retirada");
    expect(html).toContain("Libera em 5 h");
    expect(html).toContain("conserto");
  });
});

describe("WithdrawalForm", () => {
  test("explica a diferença entre comum e emergência e exige motivo", () => {
    const html = renderToStaticMarkup(<WithdrawalForm instant={false} onSubmit={noop} onCancel={() => {}} />);
    expect(html).toContain("Espera o prazo da faixa do valor");
    expect(html).toContain("Libera na hora. Sem julgamento.");
    expect(html).toContain("Motivo");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Pedir retirada/);
  });

  test("meta concluída não mostra o tipo: sai na hora", () => {
    const html = renderToStaticMarkup(<WithdrawalForm instant onSubmit={noop} onCancel={() => {}} />);
    expect(html).not.toContain("radiogroup");
    expect(html).toContain("Retirar agora");
  });
});

describe("faixas de espera", () => {
  test("rótulo pela faixa do valor", () => {
    expect(waitForAmount(5000)).toBe("1 dia");
    expect(waitForAmount(30000)).toBe("3 dias");
    expect(waitForAmount(80000)).toBe("7 dias");
    expect(waitForAmount(0)).toBeNull();
    expect(remainingLabel(NOW + 3 * 24 * 3600e3, NOW)).toBe("Libera em 3 dias");
  });
});

describe("PotsSection", () => {
  test("carregando", () => {
    expect(renderToStaticMarkup(<PotsSection />)).toContain("Carregando");
  });

  test("lista os potes e oferece criar meta", () => {
    queryData["pots.list"] = [pot(), pot({ id: "p2", name: "Moto", status: "queued", isNextInQueue: false })];
    const html = renderToStaticMarkup(<PotsSection />);
    expect(html).toContain("Viagem");
    expect(html).toContain("Moto");
    expect(html).toContain("Criar meta");
  });
});

const view = (extra = {}) => ({
  assetsCents: 500000, debtsCents: 120000, netCents: 380000,
  breakdown: { potsCents: 100000, investmentsCents: 300000, checkingCents: 100000, openInvoicesCents: 50000, futureInstallmentsCents: 30000, loansCents: 40000 },
  investments: [{ id: "i1", name: "CDB", kind: "fixed_income", institution: "Banco", balanceCents: 300000, updatedAt: 1 }],
  loans: [{ id: "l1", name: "Carro", lender: null, balanceCents: 40000, monthlyPaymentCents: 2000, remainingInstallments: 20 }],
  history: [{ year: 2026, month: 10, netCents: 300000 }, { year: 2026, month: 11, netCents: 350000 }],
  ...extra,
});

describe("NetWorthSection", () => {
  test("número grande, variação desde o mês anterior, ativos e dívidas", () => {
    queryData["netWorth.getNetWorth"] = view();
    const html = renderToStaticMarkup(<NetWorthSection />);
    expect(html).toContain("text-4xl");
    expect(html).toMatch(/R\$\s?3\.800,00/);
    expect(html).toMatch(/\+R\$\s?300,00/);
    expect(html).toContain("desde o mês anterior");
    expect(html).toContain("Ativos");
    expect(html).toContain("Dívidas");
    expect(html).toContain("Faturas em aberto");
    expect(html).toContain("Parcelas futuras");
    expect(html).toContain("Atualizar saldos");
    expect(html).toContain("CDB");
    expect(html).toContain("Carro");
  });

  test("gráfico em SVG com o accent", () => {
    queryData["netWorth.getNetWorth"] = view();
    const html = renderToStaticMarkup(<NetWorthSection />);
    expect(html).toContain("<svg");
    expect(html).toContain("stroke-accent");
  });

  test("sem histórico não inventa variação nem gráfico", () => {
    queryData["netWorth.getNetWorth"] = view({ history: [] });
    const html = renderToStaticMarkup(<NetWorthSection />);
    expect(html).toContain("Sem mês anterior para comparar ainda.");
    expect(html).not.toContain("<svg");
    expect(variationSincePrevious(view({ history: [] }))).toBeNull();
  });

  test("variação negativa usa menos", () => {
    expect(variationSincePrevious(view({ netCents: 100000 }))).toBe(-250000);
  });
});

describe("NetWorthChart", () => {
  test("com um ponto só, explica quando o gráfico aparece", () => {
    const html = renderToStaticMarkup(<NetWorthChart points={[{ year: 2026, month: 12, netCents: 1 }]} />);
    expect(html).toContain("dois meses");
  });
});
