import { useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SectionShell } from "./SectionShell";
import { errorMessage } from "./game/blueprint";
import { ChronicleBook, SeasonPanel } from "./game/SeasonPanel";
import { SeasonForm, type SeasonFormValues } from "./game/SeasonForm";

export function ChronicleSection(): JSX.Element {
  const season = useQuery(api.patrimonio.seasons.getActiveSeason, {});
  const chronicle = useQuery(api.patrimonio.seasons.getChronicle, {});
  const manage = useMutation(api.patrimonio.seasons.manageSeason);
  const [editing, setEditing] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      after?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const submit = (values: SeasonFormValues) =>
    void run(
      () => manage({ action: season ? "update" : "create", ...values }),
      () => setEditing(false),
    );

  const finish = () => {
    setConfirmFinish(false);
    void run(() => manage({ action: "finish" }));
  };

  return (
    <SectionShell title="Temporada e crônicas">
      {season === undefined ? (
        <p className="text-sm text-text-muted">Carregando…</p>
      ) : editing ? (
        <SeasonForm
          season={season}
          busy={busy}
          error={error}
          onSubmit={submit}
          onCancel={() => {
            setEditing(false);
            setError(null);
          }}
        />
      ) : (
        <div className="space-y-6">
          {season ? (
            <>
              <SeasonPanel season={season} />
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="flex-1 px-4 py-2.5 rounded-button border border-border text-text-secondary font-medium hover:bg-surface-elevated transition-colors"
                >
                  Editar
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmFinish(true)}
                  className="flex-1 px-4 py-2.5 rounded-button border border-accent text-accent font-medium disabled:opacity-50"
                >
                  Encerrar temporada
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-3 rounded-card border border-dashed border-border p-4">
              <p className="text-sm text-text-muted">Nenhuma temporada em andamento. Uma temporada dura 3 meses e tem um chefe, capítulos e itens que saem nos baús.</p>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="w-full py-2.5 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors"
              >
                Começar uma temporada
              </button>
            </div>
          )}
          {error && <p className="text-sm text-status-error">{error}</p>}
          <div>
            <p className="mb-2 font-semibold text-text-primary">Livro de crônicas</p>
            {chronicle ? <ChronicleBook seasons={chronicle} /> : <p className="text-sm text-text-muted">Carregando…</p>}
          </div>
        </div>
      )}
      {confirmFinish && (
        <ConfirmDialog
          title="Encerrar a temporada?"
          message="O resumo vai para o livro de crônicas e a temporada fica fechada."
          confirmLabel="Encerrar"
          onConfirm={finish}
          onCancel={() => setConfirmFinish(false)}
        />
      )}
    </SectionShell>
  );
}
