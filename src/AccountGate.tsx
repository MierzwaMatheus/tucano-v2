import { useConvexAuth, useMutation } from "convex/react";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "../convex/_generated/api";
import { useLogout } from "./lib/session";

function Splash({ children }: { children?: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-surface-page gap-4 p-8">
      <h1 className="text-3xl font-bold text-text-primary">Tucano</h1>
      {children ?? <p className="text-text-secondary text-sm">Carregando...</p>}
    </div>
  );
}

/**
 * Depois do login pelo GateKey, liga a conta dele à conta do Tucano (pelo e-mail) antes de
 * abrir o app. Sem login, deixa a tela de entrada aparecer.
 */
export function AccountGate({ children }: { children: ReactNode }) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const ensureAccount = useMutation(api.account.ensure);
  const logout = useLogout();
  const [state, setState] = useState<"idle" | "ready" | "error">("idle");
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!isAuthenticated) {
      setState("idle");
      return;
    }
    let alive = true;
    ensureAccount({})
      .then(() => alive && setState("ready"))
      .catch((e: unknown) => {
        if (!alive) return;
        setMessage(e instanceof Error ? e.message : String(e));
        setState("error");
      });
    return () => {
      alive = false;
    };
  }, [isAuthenticated, ensureAccount]);

  if (isLoading || (isAuthenticated && state === "idle")) return <Splash />;
  if (isAuthenticated && state === "error") {
    return (
      <Splash>
        <p className="text-status-error text-sm text-center">{message}</p>
        <button className="auth-button" onClick={() => void logout()}>
          Sair
        </button>
      </Splash>
    );
  }
  return <>{children}</>;
}
