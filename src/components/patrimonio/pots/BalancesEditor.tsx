import { useState, type JSX } from "react";
import type { NetWorthView } from "../../../../convex/patrimonio/types";
import { MoneyField, centsOf } from "./MoneyField";
import { centsToInput } from "./format";

interface Props {
  investments: NetWorthView["investments"];
  loans: NetWorthView["loans"];
  onSubmit: (input: {
    investments: { id: NetWorthView["investments"][number]["id"]; balanceCents: number }[];
    loans: { id: NetWorthView["loans"][number]["id"]; balanceCents: number }[];
  }) => Promise<boolean>;
  onCancel: () => void;
}

export function BalancesEditor({ investments, loans, onSubmit, onCancel }: Props): JSX.Element {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries([...investments, ...loans].map((x) => [x.id, centsToInput(x.balanceCents)])),
  );
  const [busy, setBusy] = useState(false);
  const set = (id: string) => (value: string) => setValues((prev) => ({ ...prev, [id]: value }));
  return (
    <form
      className="space-y-3 rounded-card border border-border-subtle p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSubmit({
            investments: investments.map((i) => ({ id: i.id, balanceCents: centsOf(values[i.id] ?? "") })),
            loans: loans.map((l) => ({ id: l.id, balanceCents: centsOf(values[l.id] ?? "") })),
          });
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-sm text-text-secondary">Confira o saldo de cada conta e ajuste o que mudou.</p>
      {investments.map((i) => (
        <MoneyField key={i.id} label={i.name} value={values[i.id] ?? ""} onChange={set(i.id)} />
      ))}
      {loans.map((l) => (
        <MoneyField key={l.id} label={`${l.name} (dívida)`} value={values[l.id] ?? ""} onChange={set(l.id)} />
      ))}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={busy}
          className="px-4 py-2 rounded-button bg-accent text-surface-page font-semibold text-sm disabled:opacity-40"
        >
          Salvar saldos
        </button>
        <button type="button" onClick={onCancel} className="px-4 py-2 rounded-button text-text-secondary text-sm">
          Cancelar
        </button>
      </div>
    </form>
  );
}
