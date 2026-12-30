import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { Smartphone, Unplug } from "lucide-react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { ConfirmDialog } from "./ConfirmDialog";

export function ConnectedWidgets(): JSX.Element | null {
  const widgets = useQuery(api.widget.list);
  const disconnect = useMutation(api.widget.disconnect);
  const [pending, setPending] = useState<Id<"widgetDevices"> | null>(null);

  if (!widgets?.length) return null;

  return (
    <section className="bg-surface-card rounded-card border border-border-subtle p-6 mb-4">
      <h2 className="text-lg font-semibold text-text-primary mb-4">
        Widgets conectados
      </h2>
      <ul className="space-y-3">
        {widgets.map((widget) => (
          <li
            key={widget.id}
            className="flex items-center justify-between gap-3 p-4 rounded-input bg-surface-elevated border border-border-subtle"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Smartphone size={20} className="text-accent shrink-0" />
              <div className="min-w-0">
                <p className="text-text-primary font-medium truncate">
                  {widget.name}
                </p>
                <p className="text-xs text-text-muted">
                  Conectado em{" "}
                  {new Date(widget.createdAt).toLocaleDateString("pt-BR")}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPending(widget.id)}
              className="shrink-0 px-3 py-2 rounded-button border border-border-subtle text-status-error text-sm font-medium hover:bg-surface-card transition-colors flex items-center gap-2"
            >
              <Unplug size={16} />
              Desconectar
            </button>
          </li>
        ))}
      </ul>
      {pending && (
        <ConfirmDialog
          title="Desconectar widget"
          message="O widget para de mostrar seus limites. Para voltar, conecte de novo pelo celular."
          confirmLabel="Desconectar"
          danger
          onConfirm={() => {
            void disconnect({ id: pending });
            setPending(null);
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </section>
  );
}
