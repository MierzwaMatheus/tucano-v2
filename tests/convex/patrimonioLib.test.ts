import { describe, expect, test } from "vitest";
import {
  XP_TABLE,
  addXp,
  fortressState,
  levelFor,
  minTransferCents,
  netWorth,
  nextPotInQueue,
  releaseAtFor,
  reserveTargetCents,
  validateTransfer,
  waitTierFor,
  weekStartFor,
  xpFor,
} from "../../convex/lib/patrimonio";

const HOUR = 60 * 60 * 1000;

describe("sala de espera", () => {
  test("até R$ 100 espera 24h", () => {
    expect(waitTierFor(1)).toEqual({ tier: "small", hours: 24 });
    expect(waitTierFor(10000)).toEqual({ tier: "small", hours: 24 });
  });

  test("de R$ 100 a R$ 500 espera 72h", () => {
    expect(waitTierFor(10001)).toEqual({ tier: "medium", hours: 72 });
    expect(waitTierFor(50000)).toEqual({ tier: "medium", hours: 72 });
  });

  test("acima de R$ 500 espera 7 dias", () => {
    expect(waitTierFor(50001)).toEqual({ tier: "large", hours: 168 });
  });

  test("valor não positivo é recusado", () => {
    expect(() => waitTierFor(0)).toThrow();
    expect(() => waitTierFor(-5)).toThrow();
  });

  test("a liberação soma as horas da faixa", () => {
    const now = Date.UTC(2026, 11, 12, 15);
    expect(releaseAtFor(5000, now)).toBe(now + 24 * HOUR);
    expect(releaseAtFor(20000, now)).toBe(now + 72 * HOUR);
    expect(releaseAtFor(90000, now)).toBe(now + 168 * HOUR);
  });
});

describe("reserva de emergência", () => {
  test("meta padrão é 6 meses de gasto médio", () => {
    expect(reserveTargetCents(300000)).toBe(1800000);
  });

  test("aceita outro número de meses", () => {
    expect(reserveTargetCents(300000, 3)).toBe(900000);
  });

  test("gasto médio negativo ou ausente vira zero", () => {
    expect(reserveTargetCents(-100)).toBe(0);
    expect(reserveTargetCents(Number.NaN)).toBe(0);
  });

  test("arredonda centavos fracionados", () => {
    expect(reserveTargetCents(100.6, 2)).toBe(201);
  });
});

describe("fila de potes", () => {
  const reserve = {
    id: "r",
    kind: "emergency" as const,
    status: "active" as const,
    balanceCents: 500,
    targetCents: 1000,
  };
  const goal = {
    id: "g",
    kind: "goal" as const,
    status: "active" as const,
    balanceCents: 0,
    targetCents: 5000,
  };

  test("reserva incompleta vem primeiro", () => {
    expect(nextPotInQueue([goal, reserve])?.id).toBe("r");
  });

  test("reserva cheia passa a vez para a meta ativa", () => {
    expect(nextPotInQueue([{ ...reserve, balanceCents: 1000 }, goal])?.id).toBe("g");
  });

  test("meta na fila ou concluída não entra", () => {
    const full = { ...reserve, balanceCents: 1000 };
    expect(nextPotInQueue([full, { ...goal, status: "queued" as const }])).toBeNull();
    expect(nextPotInQueue([full, { ...goal, status: "completed" as const }])).toBeNull();
  });

  test("sem potes, nada na fila", () => {
    expect(nextPotInQueue([])).toBeNull();
  });

  test("sem reserva cadastrada, vai para a meta ativa", () => {
    expect(nextPotInQueue([goal])?.id).toBe("g");
  });
});

describe("transferência ao desistir", () => {
  test("mínimo é 10% arredondado para cima", () => {
    expect(minTransferCents(10000)).toBe(1000);
    expect(minTransferCents(10001)).toBe(1001);
    expect(minTransferCents(5)).toBe(1);
  });

  test("valor sugerido inteiro é válido", () => {
    expect(validateTransfer(10000, 10000)).toEqual({ valid: true, minCents: 1000 });
  });

  test("abaixo do mínimo é inválido", () => {
    expect(validateTransfer(999, 10000)).toEqual({
      valid: false,
      minCents: 1000,
      reason: "below_minimum",
    });
  });

  test("zero, negativo ou fracionado é inválido", () => {
    expect(validateTransfer(0, 10000).reason).toBe("not_positive");
    expect(validateTransfer(-1, 10000).reason).toBe("not_positive");
    expect(validateTransfer(1500.5, 10000).reason).toBe("not_integer");
  });

  test("acima do sugerido é aceito", () => {
    expect(validateTransfer(20000, 10000).valid).toBe(true);
  });
});

describe("XP e nível", () => {
  test("toda ação dá XP positivo", () => {
    for (const value of Object.values(XP_TABLE)) expect(value).toBeGreaterThan(0);
    expect(xpFor("wish_held")).toBe(XP_TABLE.wish_held);
  });

  test("nível 1 começa em zero e a curva cresce", () => {
    expect(levelFor(0).level).toBe(1);
    expect(levelFor(99).level).toBe(1);
    expect(levelFor(100).level).toBe(2);
    expect(levelFor(299).level).toBe(2);
    expect(levelFor(300).level).toBe(3);
    expect(levelFor(600).level).toBe(4);
  });

  test("informa o progresso dentro do nível", () => {
    expect(levelFor(150)).toEqual({
      level: 2,
      xp: 150,
      levelStartXp: 100,
      nextLevelXp: 300,
      xpIntoLevel: 50,
      xpForNextLevel: 200,
    });
  });

  test("xp negativo vira zero", () => {
    expect(levelFor(-50).xp).toBe(0);
    expect(levelFor(-50).level).toBe(1);
  });

  test("addXp nunca diminui", () => {
    expect(addXp(100, 20)).toBe(120);
    expect(addXp(100, -50)).toBe(100);
    expect(addXp(-10, 5)).toBe(5);
  });
});

describe("fortaleza", () => {
  test("construído acompanha o saldo quando sobe", () => {
    const state = fortressState({
      reserveBalance: 500,
      reserveTarget: 1000,
      goals: [{ id: "a", balanceCents: 250, targetCents: 1000 }],
    });
    expect(state.reserve).toEqual({ builtPct: 50, currentPct: 50 });
    expect(state.goals).toEqual([{ id: "a", builtPct: 25, currentPct: 25 }]);
    expect(state.vaultCents).toBe(750);
  });

  test("construído não cai quando o saldo baixa", () => {
    const state = fortressState({
      reserveBalance: 200,
      reserveTarget: 1000,
      goals: [{ id: "a", balanceCents: 0, targetCents: 1000 }],
      prevBuiltMax: { reservePct: 80, goals: { a: 40 } },
    });
    expect(state.reserve).toEqual({ builtPct: 80, currentPct: 20 });
    expect(state.goals[0]).toEqual({ id: "a", builtPct: 40, currentPct: 0 });
    expect(state.vaultCents).toBe(200);
  });

  test("percentual trava em 100 e meta zero não divide", () => {
    const state = fortressState({
      reserveBalance: 5000,
      reserveTarget: 1000,
      goals: [{ id: "a", balanceCents: 10, targetCents: 0 }],
    });
    expect(state.reserve.currentPct).toBe(100);
    expect(state.goals[0].currentPct).toBe(0);
  });
});

describe("patrimônio líquido", () => {
  test("ativos menos dívidas", () => {
    expect(
      netWorth({
        pots: 1000,
        investments: 2000,
        checking: 500,
        openInvoices: 300,
        futureInstallments: 200,
        loans: 1000,
      }),
    ).toEqual({ assets: 3500, debts: 1500, net: 2000 });
  });

  test("pode ficar negativo", () => {
    expect(
      netWorth({
        pots: 0,
        investments: 0,
        checking: 100,
        openInvoices: 0,
        futureInstallments: 0,
        loans: 500,
      }).net,
    ).toBe(-400);
  });
});

describe("semana da revisão", () => {
  test("domingo é o início da própria semana", () => {
    expect(weekStartFor(Date.UTC(2026, 11, 13, 15))).toBe("2026-12-13");
  });

  test("sábado volta para o domingo anterior", () => {
    expect(weekStartFor(Date.UTC(2026, 11, 12, 15))).toBe("2026-12-06");
  });

  test("usa o fuso de São Paulo na virada do dia", () => {
    expect(weekStartFor(Date.UTC(2026, 11, 13, 2))).toBe("2026-12-06");
    expect(weekStartFor(Date.UTC(2026, 11, 13, 3))).toBe("2026-12-13");
  });

  test("atravessa a virada de mês e ano", () => {
    expect(weekStartFor(Date.UTC(2027, 0, 2, 15))).toBe("2026-12-27");
  });
});
