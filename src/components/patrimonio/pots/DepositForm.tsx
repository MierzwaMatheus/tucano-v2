import { useState, type JSX } from "react";
import { MoneyField, centsOf } from "./MoneyField";

interface Props {
  onSubmit: (amountCents: number) => Promise<boolean>;
  onCancel: () => void;
}

export function DepositForm({ onSubmit, onCancel }: Props): JSX.Element {
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = centsOf(amount);
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSubmit(cents);
        } finally {
          setBusy(false);
        }
      }}
    >
      <MoneyField label="Quanto você guardou (R$)" value={amount} onChange={setAmount} />
      <p className="text-xs text-text-muted">
        Use quando o dinheiro já está guardado fora da sala de espera.
      </p>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy || cents <= 0}
          className="px-4 py-2 rounded-button bg-accent text-surface-page font-semibold text-sm disabled:opacity-40"
        >
          Registrar depósito
        </button>
        <button type="button" onClick={onCancel} className="px-4 py-2 rounded-button text-text-secondary text-sm">
          Cancelar
        </button>
      </div>
    </form>
  );
}
