import { useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { SectionShell } from "./SectionShell";
import { errorMessage } from "./game/blueprint";
import { SettingsForm, type SettingsValues } from "./game/SettingsForm";

export function PatrimonioSettingsSection(): JSX.Element {
  const settings = useQuery(api.patrimonio.settings.getSettings, {});
  const update = useMutation(api.patrimonio.settings.updateSettings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const save = async (values: SettingsValues) => {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      await update(values);
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SectionShell title="Ajustes do Patrimônio">
      {settings ? (
        <SettingsForm settings={settings} busy={busy} error={error} saved={saved} onSave={(v) => void save(v)} />
      ) : (
        <p className="text-sm text-text-muted">Carregando…</p>
      )}
    </SectionShell>
  );
}
