// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { formatRelease } from "../../src/components/patrimonio/waitroom/format";

let data: Record<string, unknown> = {};
vi.mock("convex/react", () => ({
  useQuery: (ref) => data[getFunctionName(ref)],
  useMutation: () => async () => ({}),
}));

import { WaitRoomSection } from "../../src/components/patrimonio/WaitRoomSection";

const html = () => renderToStaticMarkup(<WaitRoomSection />);
const RELEASE = Date.UTC(2026, 11, 19, 23, 0);

function wish(extra = {}) {
  return {
    id: "w1", name: "Fone", amountCents: 8000, trigger: "tedio", triggerNote: null, tier: "small",
    status: "waiting", createdAt: 1, releaseAt: RELEASE, remainingMs: 5 * 3600000, resolvedAt: null,
    suggestedTransferCents: 8000, minTransferCents: 800, transferredCents: null, potId: null, ...extra,
  };
}

beforeEach(() => {
  data = {
    "patrimonio/wishes:listWishes": { waiting: [], due: [], resolved: [], scrolls: [] },
    "patrimonio/wishes:listPendingTransfers": { transfers: [], pots: [] },
  };
});

describe("formatRelease", () => {
  test("mostra dia da semana e hora no fuso de São Paulo", () => {
    expect(formatRelease(RELEASE)).toBe("libera sáb 20h");
  });
});

describe("WaitRoomSection", () => {
  test("vazia mostra o formulário com os gatilhos e o aviso", () => {
    const out = html();
    expect(out).toContain("Pôr na sala de espera");
    for (const label of ["Tédio", "Estresse", "Anúncio", "Outro"]) expect(out).toContain(label);
    expect(out).toContain("Nenhuma vontade esperando");
  });

  test("aguardando mostra a contagem e o pergaminho quando cobre o valor", () => {
    data["patrimonio/wishes:listWishes"] = {
      waiting: [wish()], due: [], resolved: [],
      scrolls: [{ id: "r1", kind: "scroll", name: "Pergaminho", description: null, maxCents: 10000, usedAt: null, createdAt: 1 }],
    };
    const out = html();
    expect(out).toContain("libera sáb 20h");
    expect(out).toContain("faltam 5h");
    expect(out).toContain("Usar pergaminho");
  });

  test("sem pergaminho que cubra, não oferece", () => {
    data["patrimonio/wishes:listWishes"] = {
      waiting: [wish()], due: [], resolved: [],
      scrolls: [{ id: "r1", kind: "scroll", name: "P", description: null, maxCents: 100, usedAt: null, createdAt: 1 }],
    };
    expect(html()).not.toContain("Usar pergaminho");
  });

  test("vencida mostra Ainda quero e Desisti", () => {
    data["patrimonio/wishes:listWishes"] = { waiting: [], due: [wish({ status: "due", remainingMs: 0 })], resolved: [], scrolls: [] };
    const out = html();
    expect(out).toContain("Ainda quero");
    expect(out).toContain("Desisti");
  });

  test("transferência sugerida mostra o valor inteiro, o mínimo, os potes e Transferi", () => {
    data["patrimonio/wishes:listPendingTransfers"] = {
      transfers: [{ id: "m1", amountCents: 8000, suggestedCents: 8000, minCents: 800, wishId: "w1", wishName: "Fone", potId: "p1", potName: "Reserva", createdAt: 1 }],
      pots: [{ id: "p1", name: "Reserva", kind: "emergency", isNextInQueue: true }, { id: "p2", name: "Viagem", kind: "goal", isNextInQueue: false }],
    };
    const out = html().replace(/ /g, " ");
    expect(out).toContain('value="80,00"');
    expect(out).toContain("mínimo R$ 8,00");
    expect(out).toContain("Viagem");
    expect(out).toContain("Transferi");
  });
});
