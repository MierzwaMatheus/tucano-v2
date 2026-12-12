import type { JSX } from "react";
import type { NetWorthView } from "../../../../convex/patrimonio/types";
import { formatBRL } from "./format";

interface Props {
  view: NetWorthView;
}

function Column({ title, total, rows }: { title: string; total: number; rows: [string, number][] }): JSX.Element {
  return (
    <div>
      <h3 className="text-xs uppercase tracking-wide text-text-muted">{title}</h3>
      <p className="font-bold text-text-primary mt-1">{formatBRL(total)}</p>
      <dl className="mt-2 space-y-1">
        {rows.map(([label, cents]) => (
          <div key={label} className="flex justify-between gap-2 text-sm">
            <dt className="text-text-secondary">{label}</dt>
            <dd className="text-text-primary">{formatBRL(cents)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function NetWorthBreakdown({ view }: Props): JSX.Element {
  const b = view.breakdown;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mt-6">
      <Column
        title="Ativos"
        total={view.assetsCents}
        rows={[
          ["Potes", b.potsCents],
          ["Investimentos", b.investmentsCents],
          ["Conta corrente", b.checkingCents],
        ]}
      />
      <Column
        title="Dívidas"
        total={view.debtsCents}
        rows={[
          ["Faturas em aberto", b.openInvoicesCents],
          ["Parcelas futuras", b.futureInstallmentsCents],
          ["Empréstimos", b.loansCents],
        ]}
      />
    </div>
  );
}
