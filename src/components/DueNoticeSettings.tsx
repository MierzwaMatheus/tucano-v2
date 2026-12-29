import { useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { Bell } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { errorMessage } from "../lib/errors";
import { Toggle } from "./Toggle";

export function DueNoticeSettings(): JSX.Element {
  const settings = useQuery(api.dueNotices.getSettings);
  const setEnabled = useMutation(api.dueNotices.setEnabled);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleChange(enabled: boolean): Promise<void> {
    setIsSaving(true);
    setError("");
    try {
      await setEnabled({ enabled });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <section className="bg-surface-card rounded-card border border-border-subtle p-6 mb-4">
      <h2 className="flex items-center gap-3 text-text-primary font-semibold mb-2">
        <Bell size={18} className="text-accent" />
        Aviso de vencimentos
      </h2>
      <p className="text-text-secondary text-sm mb-4">
        Todo dia às 8h, no Telegram: o que vence hoje, o que vence amanhã e o
        que venceu há 1, 3 ou 7 dias. Sem nada a avisar, nenhuma mensagem chega.
      </p>
      <Toggle
        label="Receber aviso no Telegram"
        checked={settings?.enabled ?? true}
        disabled={!settings || isSaving}
        onChange={(enabled) => void handleChange(enabled)}
      />
      {settings && !settings.hasTelegram && (
        <p className="text-text-muted text-sm mt-3">
          Sua conta ainda não está ligada ao Telegram, então nada será enviado.
        </p>
      )}
      {error && (
        <p role="alert" className="text-status-error text-sm mt-3">
          {error}
        </p>
      )}
    </section>
  );
}
