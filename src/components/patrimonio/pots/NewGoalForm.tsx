import { useState, type JSX } from "react";
import { INPUT_CLASS, MoneyField, centsOf } from "./MoneyField";

interface Props {
  onSubmit: (input: { name: string; targetCents: number }) => Promise<boolean>;
}

export function NewGoalForm({ onSubmit }: Props): JSX.Element {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-4 px-4 py-2 rounded-button border border-dashed border-border text-sm text-text-secondary w-full"
      >
        Criar meta
      </button>
    );
  }
  const cents = centsOf(target);
  return (
    <form
      className="mt-4 space-y-3 rounded-card border border-border-subtle p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          if (await onSubmit({ name: name.trim(), targetCents: cents })) {
            setName("");
            setTarget("");
            setOpen(false);
          }
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">Nome da meta</span>
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome da meta" className={INPUT_CLASS} />
      </label>
      <MoneyField label="Alvo (R$)" value={target} onChange={setTarget} />
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || name.trim() === "" || cents <= 0}
          className="px-4 py-2 rounded-button bg-accent text-surface-page font-semibold text-sm disabled:opacity-40"
        >
          Criar meta
        </button>
        <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-button text-text-secondary text-sm">
          Cancelar
        </button>
      </div>
    </form>
  );
}
