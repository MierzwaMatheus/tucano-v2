import { useGateKey } from "@gatekey/react";
import { useState } from "react";
import { useLogin } from "./lib/session";

/** Entrada pelo GateKey: mesma conta dos outros apps; quem não tem conta cria lá. */
export function SignInForm() {
  const login = useLogin();
  const { error } = useGateKey();
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  const handleLogin = async () => {
    setSubmitting(true);
    setErrorMsg("");
    try {
      await login();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Não foi possível entrar.");
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full flex flex-col gap-4">
      {(errorMsg || error) && (
        <p className="text-sm text-status-error text-center">
          {errorMsg || "Não foi possível entrar."}
        </p>
      )}
      <button
        type="button"
        className="auth-button"
        disabled={submitting}
        onClick={() => void handleLogin()}
      >
        {submitting ? "Abrindo o GateKey..." : "Entrar com GateKey"}
      </button>
      <p className="text-center text-sm text-text-secondary">
        Primeira vez? Crie sua conta na mesma tela.
      </p>
    </div>
  );
}
