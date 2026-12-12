import { useState, type JSX } from "react";
import type { PotView } from "../../../../convex/patrimonio/types";
import { DepositForm } from "./DepositForm";
import { WithdrawalForm, type WithdrawalKind } from "./WithdrawalForm";
import { ProgressBar } from "./ProgressBar";
import { POT_STATUS_LABEL, formatBRL, remainingLabel } from "./format";

interface Props {
  pot: PotView;
  nowMs: number;
  onDeposit: (amountCents: number) => Promise<boolean>;
  onWithdraw: (input: { amountCents: number; reason: string; kind: WithdrawalKind }) => Promise<boolean>;
  onCancelWithdrawal: (movementId: PotView["pendingMovements"][number]["id"]) => Promise<boolean>;
  onSetActive?: () => void;
}

type Mode = "none" | "deposit" | "withdraw";

export function PotCard({ pot, nowMs, onDeposit, onWithdraw, onCancelWithdrawal, onSetActive }: Props): JSX.Element {
  const [mode, setMode] = useState<Mode>("none");
  const lit = pot.isNextInQueue || pot.status === "completed";
  const waiting = pot.pendingMovements.filter((m) => m.type === "withdrawal" && m.status === "waiting");
  return (
    <li
      className={`rounded-card border p-4 ${
        pot.isNextInQueue ? "border-accent bg-accent-subtle" : "border-border-subtle bg-surface-elevated"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-semibold text-text-primary truncate">{pot.name}</h3>
          <p className="text-xs text-text-secondary mt-0.5">
            {pot.kind === "emergency" ? "Reserva" : POT_STATUS_LABEL[pot.status]}
            {pot.isNextInQueue ? " · Próximo da fila" : ""}
          </p>
        </div>
        <div className="text-right shrink-0">
          <p className="font-bold text-text-primary">{formatBRL(pot.balanceCents)}</p>
          <p className="text-xs text-text-muted">
            {pot.targetCents > 0 ? `de ${formatBRL(pot.targetCents)}` : "alvo ainda sem gasto médio"}
          </p>
        </div>
      </div>
      <div className="mt-3">
        <ProgressBar pct={pot.progressPct} active={lit} />
        <p className="text-xs text-text-muted mt-1">{pot.progressPct}%</p>
      </div>

      {waiting.length > 0 && (
        <ul className="mt-3 space-y-2">
          {waiting.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 border border-dashed border-border rounded-button px-3 py-2">
              <div className="min-w-0">
                <p className="text-sm text-text-primary">Retirada de {formatBRL(m.amountCents)}</p>
                <p className="text-xs text-text-muted truncate">
                  {remainingLabel(m.releaseAt, nowMs)}
                  {m.reason ? ` · ${m.reason}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onCancelWithdrawal(m.id)}
                className="text-sm text-text-secondary hover:text-text-primary shrink-0"
              >
                Cancelar retirada
              </button>
            </li>
          ))}
        </ul>
      )}

      {mode === "none" && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMode("deposit")}
            className="px-3 py-1.5 rounded-button border border-border text-sm text-text-primary"
          >
            Depositar
          </button>
          <button
            type="button"
            onClick={() => setMode("withdraw")}
            disabled={pot.balanceCents <= 0}
            className="px-3 py-1.5 rounded-button border border-border text-sm text-text-primary disabled:opacity-40"
          >
            Pedir retirada
          </button>
          {onSetActive && pot.kind === "goal" && pot.status === "queued" && (
            <button
              type="button"
              onClick={onSetActive}
              className="px-3 py-1.5 rounded-button border border-accent text-sm text-accent"
            >
              Tornar ativa
            </button>
          )}
        </div>
      )}
      {mode === "deposit" && (
        <DepositForm
          onCancel={() => setMode("none")}
          onSubmit={async (cents) => {
            const ok = await onDeposit(cents);
            if (ok) setMode("none");
            return ok;
          }}
        />
      )}
      {mode === "withdraw" && (
        <WithdrawalForm
          instant={pot.instantWithdrawal}
          onCancel={() => setMode("none")}
          onSubmit={async (input) => {
            const ok = await onWithdraw(input);
            if (ok) setMode("none");
            return ok;
          }}
        />
      )}
    </li>
  );
}
