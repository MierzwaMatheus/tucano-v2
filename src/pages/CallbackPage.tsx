import { useConvexAuth } from "convex/react";
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { takeReturnPath } from "../lib/session";

/** Volta do GateKey: com a sessão pronta, segue para a página de onde a pessoa saiu. */
export function CallbackPage() {
  const { isAuthenticated } = useConvexAuth();
  const [to] = useState(takeReturnPath);
  if (isAuthenticated) return <Navigate to={to === "/" ? "/finance" : to} replace />;
  return <Navigate to="/" replace />;
}
