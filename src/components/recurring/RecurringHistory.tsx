import type { JSX } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { formatBRL } from "../../lib/currency";
import { describeChange, formatDueDate, monthName } from "../../lib/recurring";
import { STATUS_LABELS } from "../../lib/ui-strings";

const HEADING_CLASS =
  "text-xs font-semibold text-text-muted uppercase tracking-wider mb-2";

export function RecurringHistory({ ruleId }: { ruleId: Id<"recurringRules"> }): JSX.Element {
  const detail = useQuery(api.recurring.get, { ruleId });
  if (!detail) {
    return (
      <div className="animate-pulse space-y-2" aria-label="Carregando histórico">
        <div className="h-4 bg-surface-elevated rounded-input w-1/2" />
        <div className="h-4 bg-surface-elevated rounded-input w-2/3" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section>
        <h3 className={HEADING_CLASS}>Reajustes e mudanças</h3>
        {detail.changes.length === 0 ? (
          <p className="text-sm text-text-muted">Nada mudou desde o cadastro.</p>
        ) : (
          <ul className="space-y-2">
            {detail.changes.map((change) => {
              const { title, detail: text } = describeChange(change);
              return (
                <li key={change._id} className="text-sm">
                  <span className="font-medium text-text-primary">{title}: </span>
                  <span className="text-text-secondary">{text}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section>
        <h3 className={HEADING_CLASS}>Meses lançados</h3>
        {detail.occurrences.length === 0 ? (
          <p className="text-sm text-text-muted">Nenhum mês lançado.</p>
        ) : (
          <ul className="custom-scrollbar max-h-60 overflow-y-auto divide-y divide-border-subtle">
            {detail.occurrences.map((tx) => (
              <li key={tx._id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <div className="min-w-0">
                  <span className="text-text-primary">{monthName(tx)}</span>
                  <span className="block text-xs text-text-muted">
                    {tx.status === "paid" ? STATUS_LABELS.PAID : STATUS_LABELS.PENDING}
                    {tx.dueDate && ` · vence ${formatDueDate(tx.dueDate)}`}
                    {tx.isOverride && " · só este mês"}
                  </span>
                </div>
                <span className="font-medium text-text-primary">{formatBRL(tx.amountCents)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
