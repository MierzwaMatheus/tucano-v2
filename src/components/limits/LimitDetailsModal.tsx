import type { JSX } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { formatBRL } from "../../lib/currency";
import { formatMonthYear, toDateInput } from "../../lib/dates";
import { ResponsiveModal } from "../FloatingActionButton";

type Details = NonNullable<FunctionReturnType<typeof api.categoryLimits.get>>;
type Entry = Details["entries"][number];

interface Props {
  categoryId: Id<"categories">;
  name: string;
  month: number;
  year: number;
  onClose: () => void;
}

export function LimitDetailsModal({
  categoryId,
  name,
  month,
  year,
  onClose,
}: Props): JSX.Element {
  const details = useQuery(api.categoryLimits.get, { categoryId, month, year });
  return (
    <ResponsiveModal
      title={`${name} · ${formatMonthYear(month, year)}`}
      onClose={onClose}
      isOpen
    >
      {!details ? (
        <p className="text-sm text-text-muted">Carregando…</p>
      ) : details.entries.length === 0 ? (
        <p className="text-sm text-text-muted">Nenhum gasto neste mês.</p>
      ) : (
        <div className="space-y-5">
          <EntryGroup
            title="Gastos"
            totalCents={details.spentCents}
            entries={details.entries.filter((entry) => !entry.isCommitted)}
          />
          <EntryGroup
            title="Contas fixas e parcelas"
            totalCents={details.committedCents}
            entries={details.entries.filter((entry) => entry.isCommitted)}
          />
        </div>
      )}
    </ResponsiveModal>
  );
}

function entryNote(entry: Entry): string {
  if (entry.totalInstallments)
    return `parcela ${entry.installmentNumber ?? 1} de ${entry.totalInstallments}`;
  if (entry.isRecurring) return "todo mês";
  const [, month, day] = toDateInput(entry.date).split("-");
  return `${day}/${month}`;
}

interface EntryGroupProps {
  title: string;
  totalCents: number;
  entries: Entry[];
}

function EntryGroup({
  title,
  totalCents,
  entries,
}: EntryGroupProps): JSX.Element | null {
  if (entries.length === 0) return null;
  return (
    <section>
      <h3 className="flex justify-between text-sm font-semibold text-text-secondary mb-2">
        <span>{title}</span>
        <span>{formatBRL(totalCents)}</span>
      </h3>
      <ul className="divide-y divide-border-subtle">
        {entries.map((entry) => (
          <li key={entry.id} className="flex items-center gap-3 py-2">
            <div className="flex-1 min-w-0">
              <div className="text-sm text-text-primary truncate">
                {entry.name}
              </div>
              <div className="text-xs text-text-muted">{entryNote(entry)}</div>
            </div>
            <span className="flex-shrink-0 text-sm font-medium text-text-primary">
              {formatBRL(entry.amountCents)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
