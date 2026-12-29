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

import { DueNoticeSettings } from "../../src/components/DueNoticeSettings";
import { dueLabel } from "../../src/lib/dueDates";
import { FinancePage } from "../../src/pages/FinancePage";

const DAY = 24 * 60 * 60 * 1000;
const html = (node) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>).replace(/\u00a0/g, " ");
const tx = (name, days, extra = {}) => ({
  _id: name, name, type: "expense", status: "pending", amountCents: 1000, isCredit: false, isRecurring: false,
  effectiveDueDate: Date.now() + days * DAY, ...extra,
});
const entry = (id, days) => ({
  kind: "entry", id, name: id, amountCents: 1000, dueDate: Date.now() + days * DAY, daysUntilDue: days,
});
const invoice = {
  kind: "invoice", cardId: "c1", name: "Nubank", month: 3, year: 2026, amountCents: 5000,
  dueDate: Date.now() + DAY, daysUntilDue: 1, isOpen: true,
};

beforeEach(() => {
  data = {};
});

test("textos do vencimento", () => {
  const now = Date.UTC(2027, 0, 7, 15);
  const label = (date) => dueLabel(Date.UTC(2027, 0, date, 15), now);
  expect(label(10)).toEqual({ text: "vence 10/01", isOverdue: false });
  expect(label(8).text).toBe("vence amanhã");
  expect(label(7)).toEqual({ text: "vence hoje", isOverdue: false });
  expect(label(6)).toEqual({ text: "venceu ontem", isOverdue: true });
  expect(label(4)).toEqual({ text: "venceu há 3 dias", isOverdue: true });
});

describe("Visão", () => {
  test("pendentes por vencimento, erro só no vencido e nada no pago", () => {
    data["transactions:listByPeriod"] = [
      tx("Depois", 1), tx("Hoje", 0), tx("Atrasada", -3), tx("Quitada", -5, { status: "paid" }),
    ];
    const out = html(<FinancePage />);
    expect(out.indexOf("Atrasada")).toBeLessThan(out.indexOf(">Hoje"));
    expect(out.indexOf(">Hoje")).toBeLessThan(out.indexOf("Depois"));
    expect(out).toMatch(/text-status-error[^>]*>venceu há 3 dias/);
    expect(out).not.toMatch(/text-status-error[^>]*>vence hoje/);
    expect(out).not.toContain("venceu há 5 dias");
  });

  test("bloco some vazio; com itens, a fatura leva aos cartões", () => {
    data["upcoming:list"] = { payables: [], receivables: [entry("Salário", 0)] };
    expect(html(<FinancePage />)).not.toContain("Próximos vencimentos");
    data["upcoming:list"] = { payables: [entry("Luz", -3), invoice], receivables: [] };
    const out = html(<FinancePage />);
    expect(out).toContain("Próximos vencimentos (2)");
    expect(out).toContain('href="/cards"');
    expect(out).toContain("Fatura Nubank · Março");
    expect(out).toContain("aberta, valor até agora");
    expect(out).not.toContain("Ver todos");
  });

  test("lista longa começa recolhida", () => {
    data["upcoming:list"] = { payables: ["A1", "A2", "A3", "A4", "A5"].map((id) => entry(id, 0)), receivables: [] };
    const out = html(<FinancePage />);
    expect(out).toContain("Ver todos (5)");
    expect(out).not.toContain("A5");
  });
});

test("ajuste do aviso: ligado, desligado e sem Telegram", () => {
  expect(html(<DueNoticeSettings />)).toContain("disabled");
  data["dueNotices:getSettings"] = { enabled: true, hasTelegram: true };
  const on = html(<DueNoticeSettings />);
  expect(on).toContain('aria-checked="true"');
  expect(on).not.toContain("ainda não está ligada");
  data["dueNotices:getSettings"] = { enabled: false, hasTelegram: false };
  const off = html(<DueNoticeSettings />);
  expect(off).toContain('aria-checked="false"');
  expect(off).toContain("ainda não está ligada");
});
