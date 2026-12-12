import { useState, type JSX } from "react";
import { INPUT_CLASS, MoneyField, centsOf } from "./MoneyField";
import { waitForAmount } from "./format";

export type WithdrawalKind = "common" | "emergency";

interface Props {
  instant: boolean;
  onSubmit: (input: { amountCents: number; reason: string; kind: WithdrawalKind }) => Promise<boolean>;
  onCancel: () => void;
}

export function WithdrawalForm({ instant, onSubmit, onCancel }: Props): JSX.Element {
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<WithdrawalKind>("common");
  const [busy, setBusy] = useState(false);
  const cents = centsOf(amount);
  const wait = waitForAmount(cents);
  const immediate = instant || kind === "emergency";
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSubmit({ amountCents: cents, reason: reason.trim(), kind });
        } finally {
          setBusy(false);
        }
      }}
    >
      <MoneyField label="Quanto retirar (R$)" value={amount} onChange={setAmount} />
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">Motivo</span>
        <textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          aria-label="Motivo"
          className={INPUT_CLASS}
        />
      </label>
      {!instant && (
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de retirada">
          {(
            [
              ["common", "Comum", "Espera o prazo da faixa do valor antes de liberar."],
              ["emergency", "Emergência", "Libera na hora. Sem julgamento."],
            ] as const
          ).map(([value, title, text]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={kind === value}
              onClick={() => setKind(value)}
              className={`text-left p-3 rounded-button border ${
                kind === value ? "border-accent bg-accent-subtle" : "border-border"
              }`}
            >
              <span className="block text-sm font-semibold text-text-primary">{title}</span>
              <span className="block text-xs text-text-secondary mt-1">{text}</span>
            </button>
          ))}
        </div>
      )}
      <p className="text-xs text-text-muted">
        {immediate
          ? "Essa retirada sai do pote na hora."
          : wait
            ? `Para esse valor, a retirada espera ${wait}. Você pode cancelar enquanto espera.`
            : "O prazo depende do valor: até R$ 100, 1 dia; até R$ 500, 3 dias; acima, 7 dias."}
      </p>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || cents <= 0 || reason.trim() === ""}
          className="px-4 py-2 rounded-button bg-accent text-surface-page font-semibold text-sm disabled:opacity-40"
        >
          {immediate ? "Retirar agora" : "Pedir retirada"}
        </button>
        <button type="button" onClick={onCancel} className="px-4 py-2 rounded-button text-text-secondary text-sm">
          Cancelar
        </button>
      </div>
    </form>
  );
}
