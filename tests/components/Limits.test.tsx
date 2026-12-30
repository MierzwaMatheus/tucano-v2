// @ts-nocheck
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, test, vi } from "vitest";

let data = {};
vi.mock("convex/react", () => ({
  useQuery: (ref, args) => (args === "skip" ? undefined : data[getFunctionName(ref)]),
  useMutation: () => async () => ({}),
}));

import { CategoryLimitField } from "../../src/components/limits/CategoryLimitField";
import { FinancePage } from "../../src/pages/FinancePage";

const html = (node) => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>).replace(/\u00a0/g, " ");
const limit = (name, usedCents, committedCents = 0) => ({
  categoryId: name, name, limitCents: 10000, usedCents, committedCents,
  spentCents: usedCents - committedCents, remainingCents: 10000 - usedCents,
});

beforeEach(() => {
  data = {};
});

test("Visão convida sem limite e mostra três quando há mais", () => {
  data["categoryLimits:list"] = [];
  expect(html(<FinancePage />)).toContain("Defina um limite");
  data["categoryLimits:list"] = [limit("Bar", 12000), limit("Lazer", 8500, 5000), limit("Casa", 100), limit("Roupa", 0)];
  const out = html(<FinancePage />);
  expect(out).toContain("R$ 20,00 acima");
  expect(out).toContain("R$ 35,00 gastos + R$ 50,00 já comprometidos");
  expect(out).toContain("Ver todos (4)");
  expect(out).not.toContain("Roupa");
});

test("campo mostra o limite salvo e quanto já está comprometido", () => {
  data["categoryLimits:get"] = {
    limitCents: 30000, spentCents: 0, committedCents: 26000, usedCents: 26000, entries: [],
    history: [{ limitCents: 30000, fromMonth: 12, fromYear: 2026, createdAt: 1 }],
  };
  const out = html(<CategoryLimitField categoryId="c" value={null} onChange={() => {}} />);
  expect(out).toContain('value="300,00"');
  expect(out).toContain("R$ 260,00 dos R$ 300,00 já estão comprometidos");
  expect(out).toContain("Dezembro 2026");
});
