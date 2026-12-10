import { useGateKey } from "@gatekey/react";
import { useConvexAuth } from "convex/react";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { takeReturnPath } from "../lib/session";

/**
 * Volta do GateKey. Espera o GateKey ler a resposta do login (o código vem no endereço desta
 * página) e só então segue para a página de onde a pessoa saiu.
 */
export function CallbackPage() {
  const gk = useGateKey();
  const { isAuthenticated } = useConvexAuth();
  const [to] = useState(takeReturnPath);
  if (isAuthenticated) return <Navigate to={to === "/" ? "/finance" : to} replace />;
  // Antes do GateKey começar, o estado ainda é "sem login": só sai daqui se o login falhar.
  if (!gk.error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface-page">
        <p className="text-text-secondary text-sm">Entrando...</p>
      </div>
    );
  }
  return <Navigate to="/" replace />;
}
