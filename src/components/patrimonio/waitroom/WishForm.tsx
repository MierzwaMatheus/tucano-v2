import { useState, type FormEvent, type JSX } from "react";
import { useMutation } from "convex/react";
import { useMonetaryInput } from "../../../hooks/useMonetaryInput";
import { toCents } from "../../../lib/currency";
import { cn } from "../../../lib/utils";
import { api } from "../../../../convex/_generated/api";
import { TRIGGER_LABELS, errorMessage, type Trigger } from "./format";

const TRIGGERS = Object.keys(TRIGGER_LABELS) as Trigger[];

export function WishForm(): JSX.Element {
  const addWish = useMutation(api.patrimonio.wishes.addWish);
  const [name, setName] = useState("");
  const [amountText, setAmountText] = useState("");
  const [amount, setAmount] = useState("");
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const onAmount = useMonetaryInput(amountText, (formatted, numeric) => {
    setAmountText(formatted);
    setAmount(numeric);
  });

  const amountCents = amount ? toCents(Number(amount)) : 0;
  const ready = name.trim() !== "" && amountCents > 0 && trigger !== null;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!ready || trigger === null) return;
    setSaving(true);
    setError(null);
    try {
      await addWish({
        name: name.trim(),
        amountCents,
        trigger,
        ...(note.trim() ? { triggerNote: note.trim() } : {}),
      });
      setName("");
      setAmountText("");
      setAmount("");
      setTrigger(null);
      setNote("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 mb-6">
      <div className="flex gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="O que deu vontade?"
          aria-label="Nome da vontade"
          className="flex-1 min-w-0 bg-surface-page border border-border rounded-input px-3 py-2.5 text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent"
        />
        <input
          value={amountText}
          onChange={onAmount}
          inputMode="numeric"
          placeholder="0,00"
          aria-label="Valor"
          className="w-28 bg-surface-page border border-border rounded-input px-3 py-2.5 text-right font-semibold text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent"
        />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Gatilho">
        {TRIGGERS.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTrigger(t)}
            aria-pressed={trigger === t}
            className={cn(
              "px-3 py-1.5 rounded-button border text-sm transition-colors",
              trigger === t
                ? "border-accent text-accent bg-accent-subtle"
                : "border-border text-text-secondary hover:bg-surface-elevated",
            )}
          >
            {TRIGGER_LABELS[t]}
          </button>
        ))}
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Nota ou link (opcional)"
        aria-label="Nota"
        className="bg-surface-page border border-border rounded-input px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent"
      />
      {error && <p className="text-sm text-status-error">{error}</p>}
      <button
        type="submit"
        disabled={!ready || saving}
        className="px-4 py-2.5 rounded-button bg-accent text-surface-page font-medium hover:bg-accent-hover transition-colors disabled:opacity-40"
      >
        Pôr na sala de espera
      </button>
    </form>
  );
}
