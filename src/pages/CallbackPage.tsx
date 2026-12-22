import { useGateKey } from "@gatekey/react";
import { useConvexAuth } from "convex/react";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { readReturnPath } from "../lib/session";

// O login automático volta com estes erros quando a pessoa ainda não entrou no GateKey.
const NEEDS_LOGIN = new Set([
  "login_required",
  "interaction_required",
  "consent_required",
  "account_selection_required",
]);

/** O login automático terminou sem sessão: não há mais o que esperar aqui. */
function silentLoginEnded(status: string): boolean {
  const params = new URLSearchParams(window.location.search);
  const error = params.get("error");
  return status === "unauthenticated" && !params.has("code") && (!error || NEEDS_LOGIN.has(error));
}

/**
 * Volta do GateKey. Espera o GateKey ler a resposta do login (o código vem no endereço desta
 * página) e só então segue para a página de onde a pessoa saiu.
 */
export function CallbackPage() {
  const gk = useGateKey();
  const { isAuthenticated } = useConvexAuth();
  const [to] = useState(readReturnPath);
  if (isAuthenticated) return <Navigate to={to === "/" ? "/finance" : to} replace />;
  // Antes do GateKey começar, o estado ainda é "sem login": só sai daqui se o login falhar.
  if (!gk.error && !silentLoginEnded(gk.status)) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-page">
        <p className="text-text-secondary text-sm">Entrando...</p>
      </div>
    );
  }
  return <Navigate to={to} replace />;
}
