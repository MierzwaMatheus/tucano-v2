import { useState } from "react";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
  useMutation,
} from "convex/react";
import { Check, Smartphone } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { SignInForm } from "../SignInForm";
import { isFramed, Message, Shell } from "./McpConsentPage";

const RETURN_URL = "tucanowidget://connect";

function Connect({ challenge }: { challenge: string }): JSX.Element {
  const authorize = useMutation(api.widget.authorize);
  const [busy, setBusy] = useState(false);
  const [returnUrl, setReturnUrl] = useState<string | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  const connect = async () => {
    setBusy(true);
    setHasFailed(false);
    try {
      const url = `${RETURN_URL}?code=${encodeURIComponent(await authorize({ challenge }))}`;
      setReturnUrl(url);
      window.location.assign(url);
    } catch {
      setHasFailed(true);
      setBusy(false);
    }
  };

  if (returnUrl)
    return (
      <div className="bg-surface-card rounded-card border border-border-subtle p-6 text-center">
        <h2 className="text-lg font-semibold text-text-primary mb-4">
          Falta só voltar ao widget
        </h2>
        <a
          href={returnUrl}
          className="block px-4 py-3 rounded-button bg-accent text-surface-page font-medium"
        >
          Abrir o widget
        </a>
      </div>
    );

  return (
    <div className="bg-surface-card rounded-card border border-border-subtle p-6">
      <div className="flex items-center gap-3 mb-4">
        <Smartphone size={28} className="text-accent shrink-0" />
        <h2 className="text-lg font-semibold text-text-primary">
          Conectar o widget a este celular
        </h2>
      </div>
      <ul className="space-y-2 mb-4 text-sm text-text-primary">
        {[
          "Vê seus limites do mês e quanto já foi usado",
          "Não vê seus lançamentos e não altera nada",
        ].map((text) => (
          <li key={text} className="flex items-start gap-2">
            <Check size={16} className="text-accent mt-0.5 shrink-0" />
            {text}
          </li>
        ))}
      </ul>
      <p className="text-xs text-text-muted mb-6">
        Só continue se foi você que tocou em Conectar no widget. Para desligar:
        Ajustes → Widgets conectados.
      </p>
      {hasFailed && (
        <p className="text-sm text-status-error mb-4">
          Não foi possível conectar. Tente de novo.
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void connect()}
        className="w-full px-4 py-3 rounded-button bg-accent text-surface-page font-medium hover:bg-accent-hover transition-colors disabled:opacity-50"
      >
        Conectar
      </button>
    </div>
  );
}

export function WidgetConnectPage(): JSX.Element {
  const challenge = new URLSearchParams(window.location.search).get(
    "challenge",
  );
  if (!challenge || isFramed())
    return (
      <Shell>
        <Message
          title="Abra pelo widget"
          text="Toque em Conectar no Tucano Widget, no seu celular."
        />
      </Shell>
    );
  return (
    <Shell>
      <AuthLoading>
        <Message title="Carregando…" text="" />
      </AuthLoading>
      <Unauthenticated>
        <SignInForm />
      </Unauthenticated>
      <Authenticated>
        <Connect challenge={challenge} />
      </Authenticated>
    </Shell>
  );
}
