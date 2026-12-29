// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, test, vi } from "vitest";

let data: Record<string, unknown> = {};
vi.mock("convex/react", () => ({
  useQuery: (ref, args) => (args === "skip" ? undefined : data[getFunctionName(ref)]),
  useMutation: () => async () => ({}),
}));

import { OpenEnvelopesStrip } from "../../src/components/envelopes/OpenEnvelopesStrip";
import { EnvelopesYearSection } from "../../src/components/envelopes/EnvelopesYearSection";
import { TransactionForm } from "../../src/components/TransactionForm";
import { EnvelopePage } from "../../src/pages/EnvelopePage";
import { EnvelopeTypesPage } from "../../src/pages/EnvelopeTypesPage";
import { FinancePage } from "../../src/pages/FinancePage";

const DEC_13 = Date.UTC(2025, 11, 13, 15);
const clean = (s: string) => s.replace(/\u00a0/g, " ");
const inRouter = (node, path = "/") =>
  clean(renderToStaticMarkup(<MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>));

function envelope(extra = {}) {
  return {
    _id: "e1", name: "Saída 13/12", typeId: "t1", typeName: "Saída com amigos", date: DEC_13,
    year: 2025, status: "open", transactionCount: 2, pendingCount: 0,
    expenseCents: 12000, incomeCents: 2000, netCents: 10000, pendingCents: 0, ...extra,
  };
}

function tx(extra = {}) {
  return {
    _id: "x1", name: "Bar", type: "expense", amountCents: 12000, status: "paid", date: DEC_13,
    isCredit: false, isRecurring: false, includeInStats: true, competenceMonth: 12, competenceYear: 2025,
    category: null, creditCard: null, contact: null, envelope: null, ...extra,
  };
}

const form = {
  type: "expense", name: "", amount: "", date: "2025-12-13", categoryId: "", status: "pending",
  isCredit: false, creditCardId: "", contactId: "", envelopeId: "", isRecurring: false,
  isSubscription: false, installments: "1", includeInStats: true, description: "",
};

const renderForm = (props = {}) =>
  renderToStaticMarkup(
    <TransactionForm
      form={form} setForm={() => {}} availableCategories={[]} creditCards={[]} contacts={[]}
      onSubmit={() => {}} {...props}
    />,
  );

beforeEach(() => {
  data = {};
});

describe("faixa de envelopes abertos", () => {
  test("sem envelope aberto não aparece", () => {
    expect(inRouter(<OpenEnvelopesStrip envelopes={[]} />)).toBe("");
  });

  test("mostra nome, custo líquido, Fechar e leva à tela do envelope", () => {
    const out = inRouter(<OpenEnvelopesStrip envelopes={[envelope()]} />);
    expect(out).toContain("Saída 13/12");
    expect(out).toContain("R$ 100,00");
    expect(out).toContain("Fechar");
    expect(out).toContain('href="/envelopes/e1"');
  });
});

describe("campo envelope no lançamento", () => {
  test("vazio por padrão e lista os abertos", () => {
    const out = renderForm({ openEnvelopes: [{ _id: "e1", name: "Saída 13/12" }] });
    expect(out).toContain("Envelope (opcional)");
    expect(out).toContain("Sem envelope");
    expect(out).toContain("Saída 13/12");
  });

  test("some sem envelope aberto e na edição", () => {
    expect(renderForm()).not.toContain("Envelope (opcional)");
    expect(renderForm({ isEditing: true, openEnvelopes: [{ _id: "e1", name: "X" }] })).not.toContain(
      "Envelope (opcional)",
    );
  });

  test("recorrente desabilita o campo e explica", () => {
    const out = renderForm({
      form: { ...form, isRecurring: true, envelopeId: "e1" },
      openEnvelopes: [{ _id: "e1", name: "Saída" }],
    });
    expect(out).toMatch(/<select id="transaction-envelope"[^>]*disabled/);
    expect(out).toContain("Lançamento recorrente não entra em envelope.");
  });
});

describe("lista de lançamentos da Visão", () => {
  test("lançamento num envelope mostra a etiqueta com link", () => {
    data["transactions:listByPeriod"] = [
      tx({ envelope: { _id: "e1", name: "Saída 13/12" }, status: "pending", effectiveDueDate: Date.UTC(2026, 0, 10, 15) }),
    ];
    const out = inRouter(<FinancePage />);
    expect(out).toContain('href="/envelopes/e1"');
    expect(out).toContain("Saída 13/12");
  });
});

describe("tela do envelope", () => {
  const page = () =>
    inRouter(
      <Routes>
        <Route path="/envelopes/:envelopeId" element={<EnvelopePage />} />
      </Routes>,
      "/envelopes/e1",
    );

  test("cabeçalho, números e lançamentos", () => {
    data["envelopes:get"] = {
      envelope: envelope({ description: "Bar do Zé" }),
      totals: { expenseCents: 12000, incomeCents: 2000, netCents: 10000, pendingCents: 0 },
      transactions: [tx(), tx({ _id: "x2", name: "Amigo devolveu", type: "income", amountCents: 2000 })],
      pending: [],
    };
    const out = page();
    expect(out).toContain("Saída 13/12");
    expect(out).toContain("Saída com amigos · 13/12/2025");
    expect(out).toContain("Bar do Zé");
    expect(out).toContain("Aberto");
    expect(out).toContain("Custo seu");
    expect(out).toContain("R$ 100,00");
    expect(out).toContain("Bruto");
    expect(out).toContain("R$ 120,00");
    expect(out).toContain("Volta");
    expect(out).toContain("Amigo devolveu");
    expect(out).toContain("Adicionar lançamentos");
    expect(out).toContain("Fechar");
    expect(out).not.toContain("Pendências");
  });

  test("pendência com contato oferece Pix; sem contato, só marcar como pago", () => {
    const withContact = tx({ _id: "p1", name: "Ingresso", status: "pending", contactId: "c1", contact: { _id: "c1", name: "Ana" } });
    const alone = tx({ _id: "p2", name: "Uber", status: "pending" });
    data["envelopes:get"] = {
      envelope: envelope({ status: "closed" }),
      totals: { expenseCents: 24000, incomeCents: 0, netCents: 24000, pendingCents: 24000 },
      transactions: [withContact, alone],
      pending: [withContact, alone],
    };
    const out = page();
    expect(out).toContain("Pendências (2)");
    expect(out.match(/Marcar como pago/g)).toHaveLength(2);
    expect(out.match(/ Pix<\/button>/g)).toHaveLength(1);
    expect(out).toContain("Fechado");
    expect(out).toContain("Reabrir");
  });
});

describe("painel: envelopes do ano", () => {
  test("uma linha por tipo com quantidade, total, média e maior", () => {
    data["envelopes:yearSummary"] = {
      year: 2025, envelopeCount: 3, netCents: 30000, openCount: 1,
      types: [{
        typeId: "t1", typeName: "Saída com amigos", isArchived: false, envelopeCount: 3, netCents: 30000,
        averageNetCents: 10000, openCount: 1,
        largest: { envelopeId: "e1", name: "Natal", date: DEC_13, netCents: 15000 },
      }],
    };
    const out = inRouter(<EnvelopesYearSection year={2025} />);
    expect(out).toContain("3 envelopes em 2025");
    expect(out).toContain("Saída com amigos");
    expect(out).toContain("R$ 300,00");
    expect(out).toContain("3× · média R$ 100,00");
    expect(out).toContain("Maior: Natal (R$ 150,00)");
    expect(out).toContain("em andamento");
  });

  test("sem envelope no ano avisa", () => {
    data["envelopes:yearSummary"] = { year: 2024, envelopeCount: 0, netCents: 0, openCount: 0, types: [] };
    expect(inRouter(<EnvelopesYearSection year={2024} />)).toContain("Nenhum envelope em 2024.");
  });
});

describe("tipos de envelope", () => {
  test("separa ativos e arquivados, com renomear e arquivar/reativar", () => {
    data["envelopes:listTypes"] = [
      { _id: "t1", name: "Viagem", isArchived: false, createdAt: 1 },
      { _id: "t2", name: "Rolê", isArchived: true, createdAt: 1 },
    ];
    const out = inRouter(<EnvelopeTypesPage />);
    expect(out).toContain("Renomear Viagem");
    expect(out).toContain("Arquivar Viagem");
    expect(out).toContain("Arquivados (1)");
    expect(out).toContain("Reativar Rolê");
  });
});
