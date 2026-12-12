// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

let fortress: unknown = undefined;
vi.mock("convex/react", () => ({ useQuery: () => fortress }));

import { FortressPlan } from "../../src/components/patrimonio/fortress/FortressPlan";
import { FortressSection } from "../../src/components/patrimonio/FortressSection";

const EMPTY = {
  reserve: { potId: null, balanceCents: 0, targetCents: 0, reserveMonths: 6, builtPct: 0, currentPct: 0 },
  goals: [],
  vaultCents: 0,
  decorations: [],
};

function view(reserve = {}, goals = [], decorations = []) {
  const r = { potId: "r1", balanceCents: 342000, targetCents: 900000, reserveMonths: 6, builtPct: 38, currentPct: 38, ...reserve };
  return {
    reserve: r,
    goals,
    vaultCents: r.balanceCents + goals.reduce((s, g) => s + g.balanceCents, 0),
    decorations,
  };
}

function goal(fields) {
  return { potId: "g1", name: "PC novo", status: "queued", balanceCents: 0, targetCents: 600000, builtPct: 0, currentPct: 0, ...fields };
}

const plan = (v) => renderToStaticMarkup(<FortressPlan view={v} />);
const count = (html, needle) => html.split(needle).length - 1;

describe("FortressPlan", () => {
  test("vazio: planta tracejada com chamada para a pedra fundamental", () => {
    const html = plan(EMPTY);
    expect(html).toContain('role="img"');
    expect(html).toContain("CRIE A RESERVA PARA LANÇAR A PEDRA FUNDAMENTAL");
    expect(html).toContain("aria-label=\"Planta da fortaleza ainda vazia");
    expect(count(html, 'data-course="solid"')).toBe(0);
    expect(html).not.toContain("stroke-accent");
  });

  test("reserva parcial acende as fiadas até o construído e mostra a cota", () => {
    const html = plan(view({}, [goal({})]));
    expect(count(html, 'data-course="solid"')).toBe(3);
    expect(count(html, 'data-course="drained"')).toBe(0);
    expect(html).toContain("6 MESES");
    expect(html).toContain(">38%<");
    expect(html).toContain("TORRE · PC NOVO · EM PLANTA");
    expect(html).toContain('data-tower="planned"');
    expect(html).toContain("muralhas construídas até 38% da reserva");
  });

  test("cofre abaixo do construído mantém a muralha com preenchimento fraco", () => {
    const html = plan(view({ builtPct: 60, currentPct: 38 }));
    expect(count(html, 'data-course="solid"')).toBe(3);
    expect(count(html, 'data-course="drained"')).toBe(2);
    expect(html).toContain(">60%<");
    expect(html).toContain("cofre da reserva em 38%");
  });

  test("meta concluída acende a torre e a bandeira", () => {
    const html = plan(
      view({ builtPct: 100, currentPct: 100, balanceCents: 900000 }, [
        goal({ name: "Bicicleta", status: "completed", builtPct: 100, currentPct: 100, balanceCents: 200000, targetCents: 200000 }),
      ], ["Estandarte"]),
    );
    expect(html).toContain('data-tower="completed"');
    expect(html).toContain('data-flag="lit"');
    expect(html).toContain("torre Bicicleta concluída");
    expect(html).toContain("Estandarte");
  });

  test("animação só acontece sem redução de movimento", () => {
    const html = plan(view());
    expect(html).toContain("motion-safe:animate-light-up");
    expect(html).not.toMatch(/[^:]animate-light-up/);
  });
});

describe("FortressSection", () => {
  beforeEach(() => {
    fortress = undefined;
  });

  test("carregando mostra o esqueleto", () => {
    expect(renderToStaticMarkup(<FortressSection />)).toContain("Carregando a planta");
  });

  test("com dados mostra a planta e os números", () => {
    fortress = view({}, [goal({})]);
    const html = renderToStaticMarkup(<FortressSection />);
    expect(html).toContain("Fortaleza");
    expect(html).toContain("R$ 3.420 de R$ 9.000");
    expect(html).toContain("Cofre");
    expect(html).toContain("PC novo");
  });

  test("sem potes oferece criar a reserva", () => {
    fortress = EMPTY;
    const html = renderToStaticMarkup(<FortressSection />);
    expect(html).toContain('href="#potes"');
  });
});
