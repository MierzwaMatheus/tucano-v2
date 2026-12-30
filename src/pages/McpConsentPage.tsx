import { useState } from "react";
import {
  Authenticated,
  AuthLoading,
  Unauthenticated,
  useAction,
  useQuery,
} from "convex/react";
import { ShieldCheck, ShieldAlert, Check } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { SignInForm } from "../SignInForm";

export function isFramed(): boolean {
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
}

export function Shell({ children }: { children: React.ReactNode }): JSX.Element {
  return (
    <div className="min-h-screen flex items-center justify-center bg-surface-page p-6">
      <div className="w-full max-w-md mx-auto">
        <h1 className="text-center text-2xl font-bold text-accent mb-6">
          Tucano
        </h1>
        {children}
      </div>
    </div>
  );
}

export function Message({
  title,
  text,
}: {
  title: string;
  text: string;
}): JSX.Element {
  return (
    <div className="bg-surface-card rounded-card border border-border-subtle p-6 text-center">
      <h2 className="text-lg font-semibold text-text-primary mb-2">{title}</h2>
      <p className="text-sm text-text-secondary">{text}</p>
    </div>
  );
}

interface ConsentProps {
  requestId: string;
}

function Consent({ requestId }: ConsentProps): JSX.Element {
  const request = useQuery(api.mcp.getAuthRequest, { requestId });
  const authorize = useAction(api.mcp.authorize);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<"approved" | "denied" | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (request === undefined) return <Message title="Carregando…" text="" />;
  if (request === null)
    return (
      <Message
        title="Pedido não encontrado"
        text="Este link expirou ou já foi usado. Volte ao app que pediu acesso e tente conectar de novo."
      />
    );
  if (done || request.status !== "pending")
    return (
      <Message
        title={
          (done ?? request.status) === "denied"
            ? "Acesso recusado"
            : "Acesso autorizado"
        }
        text="Pode fechar esta página e voltar para o app."
      />
    );
  if (request.kind === "device")
    return (
      <Message
        title="Pedido não suportado"
        text="Este tipo de conexão está desligado no Tucano."
      />
    );

  const decide = async (approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const { redirectUrl } = await authorize({ requestId, approve });
      setDone(approve ? "approved" : "denied");
      if (redirectUrl) window.location.assign(redirectUrl);
    } catch {
      setError("Não foi possível concluir. Tente de novo.");
      setBusy(false);
    }
  };

  const appName = request.clientName || "Um app";
  const redirectHost = (() => {
    try {
      return request.redirectUri ? new URL(request.redirectUri).host : null;
    } catch {
      return null;
    }
  })();

  return (
    <div className="bg-surface-card rounded-card border border-border-subtle p-6">
      <div className="flex items-center gap-3 mb-4">
        <ShieldCheck size={28} className="text-accent shrink-0" />
        <div>
          <h2 className="text-lg font-semibold text-text-primary">
            {appName} quer acessar seu Tucano
          </h2>
          <p className="text-xs text-text-muted">
            Nome informado pelo próprio app, não verificado
            {redirectHost ? ` · volta para ${redirectHost}` : ""}
          </p>
        </div>
      </div>

      <p className="text-sm text-text-secondary mb-3">
        Se você autorizar, ele vai poder:
      </p>
      <ul className="space-y-2 mb-6">
        {request.scopes.map((scope) => (
          <li
            key={scope.name}
            className="flex items-start gap-2 text-sm text-text-primary"
          >
            <Check size={16} className="text-accent mt-0.5 shrink-0" />
            {scope.description}
          </li>
        ))}
      </ul>

      <p className="text-xs text-text-muted mb-6">
        Sua senha não é compartilhada. Você pode desconectar quando quiser em
        Ajustes → Agentes conectados.
      </p>

      {error && <p className="text-sm text-status-error mb-4">{error}</p>}

      <div className="flex gap-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide(false)}
          className="flex-1 px-4 py-2.5 rounded-button border border-border-subtle text-text-secondary font-medium hover:bg-surface-elevated transition-colors disabled:opacity-50"
        >
          Recusar
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void decide(true)}
          className="flex-1 px-4 py-2.5 rounded-button bg-accent text-surface-page font-medium hover:bg-accent-hover transition-colors disabled:opacity-50"
        >
          Autorizar
        </button>
      </div>
    </div>
  );
}

export function McpConsentPage(): JSX.Element {
  const requestId = new URLSearchParams(window.location.search).get("request");

  if (isFramed())
    return (
      <Shell>
        <div className="flex items-center gap-2 text-status-error text-sm">
          <ShieldAlert size={18} />
          Por segurança, abra esta página direto no navegador.
        </div>
      </Shell>
    );

  if (!requestId)
    return (
      <Shell>
        <Message
          title="Link incompleto"
          text="Abra o link que o app gerou ao pedir acesso ao Tucano."
        />
      </Shell>
    );

  return (
    <Shell>
      <AuthLoading>
        <Message title="Carregando…" text="" />
      </AuthLoading>
      <Unauthenticated>
        <p className="text-center text-sm text-text-secondary mb-4">
          Entre na sua conta para autorizar o acesso.
        </p>
        <SignInForm />
      </Unauthenticated>
      <Authenticated>
        <Consent requestId={requestId} />
      </Authenticated>
    </Shell>
  );
}
