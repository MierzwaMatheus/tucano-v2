import { useState, type JSX } from "react";
import type { FunctionReturnType } from "convex/server";
import { CalendarClock, ChevronRight, CreditCard } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../convex/_generated/api";
import { formatBRL } from "../lib/currency";
import { MONTHS } from "../lib/dates";
import { dueLabel } from "../lib/dueDates";
import { cn } from "../lib/utils";

type Payable = FunctionReturnType<typeof api.upcoming.list>["payables"][number];

const COLLAPSED_ITEMS = 4;
const ROW = "flex items-center gap-3 px-4 py-2.5";

interface Props {
  payables: Payable[];
}

export function UpcomingDues({ payables }: Props): JSX.Element | null {
  const [isExpanded, setIsExpanded] = useState(false);
  if (payables.length === 0) return null;
  const visible = isExpanded ? payables : payables.slice(0, COLLAPSED_ITEMS);

  return (
    <section aria-label="Próximos vencimentos" className="mb-5">
      <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider px-1 mb-2 flex items-center gap-1.5">
        <CalendarClock size={12} /> Próximos vencimentos ({payables.length})
      </h2>
      <ul className="bg-surface-card rounded-card border border-border-subtle shadow-card divide-y divide-border-subtle overflow-hidden">
        {visible.map((item) =>
          item.kind === "invoice" ? (
            <li key={`${item.cardId}-${item.year}-${item.month}`}>
              <Link
                to="/cards"
                className={cn(ROW, "hover:bg-surface-elevated transition-colors")}
              >
                <DueContent
                  item={item}
                  title={`Fatura ${item.name} · ${MONTHS[item.month - 1]}`}
                />
                <ChevronRight
                  size={14}
                  className="flex-shrink-0 text-text-muted"
                />
              </Link>
            </li>
          ) : (
            <li key={item.id} className={ROW}>
              <DueContent item={item} title={item.name} />
            </li>
          ),
        )}
      </ul>
      {payables.length > COLLAPSED_ITEMS && (
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded}
          className="w-full py-2 text-xs font-medium text-text-secondary hover:text-accent transition-colors"
        >
          {isExpanded ? "Ver menos" : `Ver todos (${payables.length})`}
        </button>
      )}
    </section>
  );
}

interface DueContentProps {
  item: Payable;
  title: string;
}

function DueContent({ item, title }: DueContentProps): JSX.Element {
  const due = dueLabel(item.dueDate);
  return (
    <>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-medium text-text-primary flex items-center gap-1.5">
          {item.kind === "invoice" && (
            <CreditCard size={12} className="flex-shrink-0 text-text-muted" />
          )}
          <span className="truncate">{title}</span>
        </div>
        <div className="text-xs text-text-muted">
          <span className={cn(due.isOverdue && "text-status-error")}>
            {due.text}
          </span>
          {item.kind === "invoice" &&
            item.isOpen &&
            " · aberta, valor até agora"}
        </div>
      </div>
      <span className="flex-shrink-0 text-sm font-bold text-text-primary">
        {formatBRL(item.amountCents)}
      </span>
    </>
  );
}
