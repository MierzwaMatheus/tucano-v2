import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Link } from "react-router-dom";
import { Bot, ChevronRight, Unplug } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { ConfirmDialog } from "./ConfirmDialog";

function formatWhen(ms: number | undefined): string {
  if (!ms) return "nunca usado";
  return new Date(ms).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ConnectedAgents(): JSX.Element {
  const connections = useQuery(api.mcp.listConnections);
  const revoke = useMutation(api.mcp.revokeConnection);
  const [pending, setPending] = useState<{ id: string; name: string } | null>(
    null,
  );

  return (
    <section className="bg-surface-card rounded-card border border-border-subtle p-6 mb-4">
      <h2 className="text-lg font-semibold text-text-primary mb-1">
        Agentes conectados
      </h2>
      <p className="text-sm text-text-secondary mb-4">
        Apps de IA que você autorizou a usar o Tucano, como o Claude.
      </p>

      <Link
        to="/connect"
        className="flex items-center justify-between p-4 mb-4 rounded-input bg-accent-subtle border border-border-subtle text-text-primary font-medium hover:bg-surface-elevated transition-colors"
      >
        Como conectar ao Claude, ChatGPT e outros apps
        <ChevronRight size={18} className="text-accent" />
      </Link>

      {connections === undefined ? (
        <p className="text-sm text-text-muted">Carregando…</p>
      ) : connections.length === 0 ? (
        <p className="text-sm text-text-muted">Nenhum agente conectado.</p>
      ) : (
        <ul className="space-y-3">
          {connections.map((c) => (
            <li
              key={c.id}
              className="flex items-center justify-between gap-3 p-4 rounded-input bg-surface-elevated border border-border-subtle"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Bot size={20} className="text-accent shrink-0" />
                <div className="min-w-0">
                  <p className="text-text-primary font-medium truncate">
                    {c.name}
                  </p>
                  <p className="text-xs text-text-muted">
                    Conectado em {formatWhen(c.createdAt)} · último uso:{" "}
                    {formatWhen(c.lastUsedAt)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPending({ id: c.id, name: c.name })}
                className="shrink-0 px-3 py-2 rounded-button border border-border-subtle text-status-error text-sm font-medium hover:bg-surface-card transition-colors flex items-center gap-2"
              >
                <Unplug size={16} />
                Desconectar
              </button>
            </li>
          ))}
        </ul>
      )}

      {pending && (
        <ConfirmDialog
          title="Desconectar agente"
          message={`${pending.name} perde o acesso ao Tucano na hora. Para usar de novo, será preciso autorizar outra vez.`}
          confirmLabel="Desconectar"
          danger
          onConfirm={() => {
            void revoke({ id: pending.id });
            setPending(null);
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </section>
  );
}
