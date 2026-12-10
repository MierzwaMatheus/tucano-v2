import { useGateKey } from "@gatekey/react";
import { useCallback } from "react";

const RETURN_KEY = "tucano:returnTo";

/** Entra pelo GateKey e volta para a página em que a pessoa estava. */
export function useLogin() {
  const { login } = useGateKey();
  return useCallback(() => {
    const here = window.location.pathname + window.location.search;
    sessionStorage.setItem(RETURN_KEY, here === "/login" || here.startsWith("/callback") ? "/" : here);
    return login();
  }, [login]);
}

/** Para onde ir depois do retorno do GateKey em /callback. */
export function takeReturnPath(): string {
  const path = sessionStorage.getItem(RETURN_KEY) ?? "/";
  sessionStorage.removeItem(RETURN_KEY);
  return path.startsWith("/") ? path : "/";
}

export function useLogout() {
  const { logout } = useGateKey();
  return useCallback(() => logout(), [logout]);
}
