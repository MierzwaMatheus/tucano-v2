import { useState, type JSX, type ReactNode } from "react";
import { ChevronDown, ChevronUp, CreditCard, Pause, Pencil, Play, XCircle } from "lucide-react";
import { formatBRL } from "../../lib/currency";
import {
  formatDueDate,
  monthName,
  SITUATION_LABELS,
  type RecurringRule,
} from "../../lib/recurring";
import { cn } from "../../lib/utils";
import type { RecurringAction } from "./RecurringActionDialog";
import { RecurringHistory } from "./RecurringHistory";

interface Props {
  rule: RecurringRule;
  onEdit: () => void;
  onAction: (action: RecurringAction) => void;
}

export function RecurringCard({ rule, onEdit, onAction }: Props): JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const isOpen = rule.situation === "active" || rule.situation === "paused";

  return (
    <article className="bg-surface-card rounded-card border border-border-subtle shadow-card px-4 py-3">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        aria-expanded={expanded}
        className="w-full flex items-start gap-3 text-left"
      >
        <div className="flex-1 min-w-0">
          <div className="font-medium text-text-primary truncate">{rule.name}</div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-xs text-text-muted">
            <span
              className={cn(
                "px-1.5 py-0.5 rounded-full",
                rule.situation === "active" && "bg-accent-subtle text-accent",
                rule.situation === "paused" && "bg-status-warning/10 text-status-warning",
                !isOpen && "bg-surface-elevated text-text-muted",
              )}
            >
              {SITUATION_LABELS[rule.situation]}
            </span>
            {rule.next && <span>Próximo: {formatDueDate(rule.next.dueDate)}</span>}
            {rule.card && (
              <span className="flex items-center gap-1">
                <CreditCard size={11} /> {rule.card.name}
              </span>
            )}
            {rule.category && <span>{rule.category.name}</span>}
            {!rule.includeInStats && <span>Fora do resumo</span>}
          </div>
          {rule.upcomingAmount && isOpen && (
            <p className="text-xs text-text-secondary mt-1">
              Passa a {formatBRL(rule.upcomingAmount.amountCents)} em {monthName(rule.upcomingAmount)}
            </p>
          )}
          {rule.end && (
            <p className="text-xs text-text-secondary mt-1">Último mês: {monthName(rule.end)}</p>
          )}
        </div>
        <span className="font-bold text-text-primary flex-shrink-0">
          {formatBRL(rule.amountCents)}
        </span>
        {expanded ? (
          <ChevronUp size={16} className="text-text-muted flex-shrink-0 mt-1" />
        ) : (
          <ChevronDown size={16} className="text-text-muted flex-shrink-0 mt-1" />
        )}
      </button>

      {expanded && (
        <div className="mt-4 pt-4 border-t border-border-subtle space-y-4">
          {rule.description && (
            <p className="text-sm text-text-secondary">{rule.description}</p>
          )}
          {rule.situation !== "cancelled" && (
            <div className="flex flex-wrap gap-2">
              <ActionButton icon={<Pencil size={14} />} label="Alterar" onClick={onEdit} />
              {rule.situation === "active" && (
                <ActionButton icon={<Pause size={14} />} label="Pausar" onClick={() => onAction("pause")} />
              )}
              {rule.situation === "paused" && (
                <ActionButton icon={<Play size={14} />} label="Retomar" onClick={() => onAction("resume")} />
              )}
              {isOpen && (
                <ActionButton
                  icon={<XCircle size={14} />}
                  label="Cancelar"
                  onClick={() => onAction("cancel")}
                  danger
                />
              )}
            </div>
          )}
          <RecurringHistory ruleId={rule._id} />
        </div>
      )}
    </article>
  );
}

interface ActionButtonProps {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}

function ActionButton({ icon, label, onClick, danger = false }: ActionButtonProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 px-3 py-2 text-sm font-medium rounded-button border border-border text-text-secondary transition-colors",
        danger
          ? "hover:border-status-error hover:text-status-error"
          : "hover:border-accent hover:text-accent",
      )}
    >
      {icon} {label}
    </button>
  );
}
