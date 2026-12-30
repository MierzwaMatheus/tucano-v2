import { useState, type JSX } from "react";
import type { FunctionReturnType } from "convex/server";
import { ChevronRight, Gauge } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../../convex/_generated/api";
import { formatBRL } from "../../lib/currency";
import { cn } from "../../lib/utils";
import { LimitBar } from "./LimitBar";
import { LimitDetailsModal } from "./LimitDetailsModal";

type Limit = FunctionReturnType<typeof api.categoryLimits.list>[number];

const COLLAPSED_ITEMS = 3;

interface Props {
  limits: Limit[];
  month: number;
  year: number;
}

export function MonthLimits({ limits, month, year }: Props): JSX.Element {
  const [isExpanded, setIsExpanded] = useState(false);
  const [selected, setSelected] = useState<Limit | null>(null);

  if (limits.length === 0)
    return (
      <Link
        to="/categories"
        className="flex items-center justify-between bg-surface-card rounded-card border border-border-subtle shadow-card px-4 py-3 mb-5 hover:bg-surface-elevated transition-colors"
      >
        <span className="flex items-center gap-2 text-sm text-text-secondary">
          <Gauge size={16} className="flex-shrink-0 text-accent" />
          Defina um limite ao editar uma categoria e receba aviso no Telegram
        </span>
        <ChevronRight size={16} className="flex-shrink-0 text-text-muted" />
      </Link>
    );

  const visible = isExpanded ? limits : limits.slice(0, COLLAPSED_ITEMS);
  return (
    <section aria-label="Limites do mês" className="mb-5">
      <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider px-1 mb-2 flex items-center gap-1.5">
        <Gauge size={12} /> Limites do mês
      </h2>
      <ul className="bg-surface-card rounded-card border border-border-subtle shadow-card divide-y divide-border-subtle overflow-hidden">
        {visible.map((limit) => (
          <li key={limit.categoryId}>
            <button
              type="button"
              onClick={() => setSelected(limit)}
              className="w-full text-left px-4 py-3 hover:bg-surface-elevated transition-colors"
            >
              <LimitContent limit={limit} />
            </button>
          </li>
        ))}
      </ul>
      {limits.length > COLLAPSED_ITEMS && (
        <button
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-expanded={isExpanded}
          className="w-full py-2 text-xs font-medium text-text-secondary hover:text-accent transition-colors"
        >
          {isExpanded ? "Ver menos" : `Ver todos (${limits.length})`}
        </button>
      )}
      <p className="text-xs text-text-muted px-1 mt-1">
        Conta pela data da compra, não pela fatura.
      </p>
      {selected && (
        <LimitDetailsModal
          categoryId={selected.categoryId}
          name={selected.name}
          month={month}
          year={year}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}

function LimitContent({ limit }: { limit: Limit }): JSX.Element {
  const isOver = limit.remainingCents < 0;
  return (
    <>
      <span className="flex items-baseline justify-between gap-3 mb-2">
        <span className="text-sm font-medium text-text-primary truncate">
          {limit.icon} {limit.name}
        </span>
        <span
          className={cn(
            "flex-shrink-0 text-sm font-bold",
            isOver ? "text-status-error" : "text-text-primary",
          )}
        >
          {isOver
            ? `${formatBRL(-limit.remainingCents)} acima`
            : `restam ${formatBRL(limit.remainingCents)}`}
        </span>
      </span>
      <LimitBar
        label={limit.name}
        usedCents={limit.usedCents}
        limitCents={limit.limitCents}
      />
      <span className="block text-xs text-text-muted mt-1.5">
        {formatBRL(limit.usedCents)} de {formatBRL(limit.limitCents)}
        {limit.committedCents > 0 &&
          ` · ${formatBRL(limit.spentCents)} gastos + ${formatBRL(limit.committedCents)} já comprometidos`}
      </span>
    </>
  );
}
