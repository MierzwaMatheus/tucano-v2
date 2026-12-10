import { describeGateKeyError, useGateKey } from "@gatekey/react";
import { useState } from "react";
import { useLogin } from "./lib/session";

/** Entrada pelo GateKey: mesma conta dos outros apps; quem não tem conta cria lá. */
export function SignInForm() {
  const login = useLogin();
  const { error } = useGateKey();
  const [submitting, setSubmitting] = useState(false);
  const [loginError, setLoginError] = useState<unknown>(null);

  const handleLogin = async () => {
    setSubmitting(true);
    setLoginError(null);
    try {
      await login();
    } catch (e) {
      setLoginError(e);
      setSubmitting(false);
    }
  };

  const failure = loginError ?? error;
  const described = failure ? describeGateKeyError(failure, { appName: "Tucano" }) : null;

  return (
    <div className="w-full flex flex-col gap-4">
      {described && (
        <div className="text-center">
          <p className="text-sm text-status-error">{described.message}</p>
          {described.code && (
            <p className="mt-1 text-xs text-text-secondary">Código: {described.code}</p>
          )}
        </div>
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
