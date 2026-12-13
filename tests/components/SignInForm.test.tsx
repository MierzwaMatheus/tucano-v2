// @ts-nocheck
// Erro do login na tela de entrada: frase amigável do SDK e o código num detalhe discreto,
// nunca o texto técnico do servidor.
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, test, vi } from "vitest";

let gkError: unknown = null;
vi.mock("@gatekey/react", async (importOriginal) => ({
  ...(await importOriginal()),
  useGateKey: () => ({ error: gkError }),
}));
vi.mock("../../src/lib/session", () => ({ useLogin: () => async () => {} }));

import { SignInForm } from "../../src/SignInForm";

const html = () => renderToStaticMarkup(<SignInForm />);

beforeEach(() => {
  gkError = null;
});

describe("SignInForm", () => {
  test("sem erro, não mostra aviso", () => {
    expect(html()).not.toContain("text-status-error");
  });

  test("mostra a frase amigável e o código discreto", () => {
    gkError = Object.assign(new Error("raw"), { code: "network_error" });
    const out = html();
    expect(out).toContain("Sem conexão com o login. Confira sua internet e tente de novo.");
    expect(out).toMatch(/<[^>]*text-xs[^>]*>[^<]*network_error/);
  });

  test("access_denied usa a frase do GateKey", () => {
    gkError = Object.assign(new Error("Seu acesso ao Tucano está suspenso."), {
      code: "access_denied",
      stateVerified: true,
    });
    const out = html();
    expect(out).toContain("Seu acesso ao Tucano está suspenso.");
    expect(out).toContain("access_denied");
  });

  test("não vaza detail nem error_description cru", () => {
    gkError = Object.assign(new Error("Falha"), {
      code: "server_error",
      detail: "stack secreto do servidor",
      error_description: "descricao crua",
    });
    const out = html();
    expect(out).toContain("Algo deu errado do nosso lado.");
    expect(out).not.toContain("stack secreto");
    expect(out).not.toContain("descricao crua");
  });

  test("erro sem código cai na frase genérica, sem código", () => {
    gkError = new Error("boom");
    const out = html();
    expect(out).toContain("Não foi possível entrar. Tente de novo.");
    expect(out).not.toContain("boom");
  });
});
