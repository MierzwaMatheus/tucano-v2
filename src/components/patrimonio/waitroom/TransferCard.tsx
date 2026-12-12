import { useState, type JSX } from "react";
import { useMutation } from "convex/react";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useMonetaryInput } from "../../../hooks/useMonetaryInput";
import { formatBRL, toCents } from "../../../lib/currency";
import { api } from "../../../../convex/_generated/api";
import { errorMessage } from "./format";

export interface PendingTransfer {
  id: Id<"potMovements">;
  amountCents: number;
  suggestedCents: number;
  minCents: number;
  wishName: string | null;
  potId: Id<"savingsPots">;
  potName: string;
}

export interface TransferTarget {
  id: Id<"savingsPots">;
  name: string;
}

interface Props {
  transfer: PendingTransfer;
  pots: TransferTarget[];
}

function toInputText(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function TransferCard({ transfer, pots }: Props): JSX.Element {
  const confirmTransfer = useMutation(api.patrimonio.wishes.confirmTransfer);
  const redirectTransfer = useMutation(api.patrimonio.wishes.redirectTransfer);
  const [amountText, setAmountText] = useState(toInputText(transfer.amountCents));
  const [amountCents, setAmountCents] = useState(transfer.amountCents);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const onAmount = useMonetaryInput(amountText, (formatted, numeric) => {
    setAmountText(formatted);
    setAmountCents(numeric ? toCents(Number(numeric)) : 0);
  });

  const belowMin = amountCents < transfer.minCents;

  async function run(work: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="border border-accent rounded-card p-4">
      <p className="text-sm text-text-secondary">
        {transfer.wishName ? `Você segurou ${transfer.wishName}. ` : ""}Transfira para a caixinha e
        confirme aqui.
      </p>
      <div className="flex items-center gap-2 mt-3">
        <span className="text-text-muted text-sm">R$</span>
        <input
          value={amountText}
          onChange={onAmount}
          inputMode="numeric"
          aria-label="Valor transferido"
          className="flex-1 min-w-0 bg-surface-page border border-border rounded-input px-3 py-2 text-2xl font-bold text-text-primary tabular-nums focus:outline-none focus:border-accent"
        />
      </div>
      <p className={belowMin ? "mt-1 text-xs text-status-error" : "mt-1 text-xs text-text-muted"}>
        Sugerido {formatBRL(transfer.suggestedCents)} · mínimo {formatBRL(transfer.minCents)}
      </p>
      <label className="flex items-center gap-2 mt-3 text-sm text-text-secondary">
        Pote
        <select
          value={transfer.potId}
          disabled={busy}
          onChange={(e) =>
            run(() =>
              redirectTransfer({
                movementId: transfer.id,
                potId: e.target.value as Id<"savingsPots">,
              }),
            )
          }
          className="flex-1 bg-surface-page border border-border rounded-input px-3 py-2 text-text-primary focus:outline-none focus:border-accent"
        >
          {pots.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      {error && <p className="mt-2 text-sm text-status-error">{error}</p>}
      <button
        type="button"
        disabled={busy || belowMin}
        onClick={() => run(() => confirmTransfer({ movementId: transfer.id, amountCents }))}
        className="mt-3 w-full px-4 py-2.5 rounded-button bg-accent text-surface-page font-medium hover:bg-accent-hover transition-colors disabled:opacity-40"
      >
        Transferi
      </button>
    </li>
  );
}
