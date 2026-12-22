// @ts-nocheck
// Volta do login: quem saiu da permissão do MCP tem de cair nela de novo, não em /finance.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

let gk = { status: "loading", error: null };
let isAuthenticated = false;
vi.mock("@gatekey/react", () => ({ useGateKey: () => gk }));
vi.mock("convex/react", () => ({ useConvexAuth: () => ({ isAuthenticated }) }));
vi.mock("react-router-dom", () => ({ Navigate: ({ to }) => <i data-to={to} /> }));

import { rememberReturnPath } from "../../src/lib/session";
import { CallbackPage } from "../../src/pages/CallbackPage";

const CONSENT = "/mcp/consent?request=abc";
const html = () => renderToStaticMarkup(<CallbackPage />);
const at = (search) => vi.stubGlobal("window", { location: { search } });

beforeEach(() => {
  const data = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, v),
    removeItem: (k) => data.delete(k),
  });
  gk = { status: "loading", error: null };
  isAuthenticated = false;
  at("?code=1&state=2");
});

describe("CallbackPage", () => {
  test("volta para a permissão mesmo montando duas vezes", () => {
    expect(rememberReturnPath(new URL(`https://x.test${CONSENT}`))).toBe(true);
    expect(html()).toContain("Entrando");
    isAuthenticated = true;
    expect(html()).toContain(`data-to="${CONSENT}"`);
  });

  test("sem página guardada, abre as finanças", () => {
    isAuthenticated = true;
    expect(html()).toContain('data-to="/finance"');
  });

  test("login automático sem sessão volta para a permissão, que pede o login", () => {
    rememberReturnPath(new URL(`https://x.test${CONSENT}`));
    gk = { status: "unauthenticated", error: null };
    at("?error=login_required&state=2");
    expect(html()).toContain(`data-to="${CONSENT}"`);
  });

  test("com o código ainda por ler, espera", () => {
    gk = { status: "unauthenticated", error: null };
    expect(html()).toContain("Entrando");
  });

  test("o próprio /callback nunca vira destino", () => {
    rememberReturnPath(new URL("https://x.test/callback?code=1"));
    isAuthenticated = true;
    expect(html()).toContain('data-to="/finance"');
  });
});
