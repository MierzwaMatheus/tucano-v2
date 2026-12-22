import { useGateKey } from "@gatekey/react";
import { useCallback } from "react";

const RETURN_KEY = "tucano:returnTo";

/**
 * Guarda a página atual antes de sair para o GateKey. Serve também de `silentSignIn`: em aba
 * nova o SDK redireciona sozinho, sem passar pelo useLogin, e a página se perderia na volta.
 */
export function rememberReturnPath(url: URL): boolean {
  const here = url.pathname + url.search;
  sessionStorage.setItem(RETURN_KEY, here === "/login" || here.startsWith("/callback") ? "/" : here);
  return true;
}

/** Entra pelo GateKey e volta para a página em que a pessoa estava. */
export function useLogin() {
  const { login } = useGateKey();
  return useCallback(() => {
    rememberReturnPath(new URL(window.location.href));
    return login();
  }, [login]);
}

/**
 * Para onde ir depois do retorno do GateKey em /callback. Não apaga o valor: o AccountGate
 * desmonta e remonta a página durante a entrada, e cada novo login grava por cima.
 */
export function readReturnPath(): string {
  const path = sessionStorage.getItem(RETURN_KEY) ?? "/";
  return path.startsWith("/") ? path : "/";
}

export function useLogout() {
  const { logout } = useGateKey();
  return useCallback(() => logout(), [logout]);
}
