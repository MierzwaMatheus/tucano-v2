import type { JSX } from "react";
import { CreditCard, Pencil, RotateCcw, Trash2 } from "lucide-react";
import { formatBRL } from "../../lib/currency";
import { formatMonthYear } from "../../lib/dates";
import { formatEnvelopeDate } from "../../lib/envelopes";
import { CardSummary, pluralize } from "../../lib/invoices";
import { cn } from "../../lib/utils";
import { InvoiceStatusBadge } from "./InvoiceStatusBadge";

interface Props {
  card: CardSummary;
  isSelected: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onDisable: () => void;
  onEnable: () => void;
}

const ICON_BUTTON =
  "p-2 rounded-button text-text-muted hover:text-text-secondary hover:bg-surface-elevated transition-colors";

export function CardTile({
  card,
  isSelected,
  onSelect,
  onEdit,
  onDisable,
  onEnable,
}: Props): JSX.Element {
  const { focus, current } = card;
  const showsOlderInvoice =
    focus.month !== current.month || focus.year !== current.year;
  const amountCents =
    focus.remainingCents > 0 ? focus.remainingCents : focus.totalCents;

  return (
    <article
      className={cn(
        "bg-surface-card rounded-card border shadow-card transition-colors",
        isSelected ? "border-accent" : "border-border-subtle",
      )}
    >
      <div className="flex items-center gap-3 px-4 pt-4">
        <span
          className={cn(
            "flex-shrink-0 p-2 rounded-input text-white",
            !card.color && "bg-surface-elevated",
          )}
          style={card.color ? { background: card.color } : undefined}
        >
          <CreditCard size={18} aria-hidden="true" />
        </span>
        <div className="flex-1 min-w-0">
          <h2 className="font-semibold text-text-primary truncate">
            {card.name}
          </h2>
          <p className="text-xs text-text-muted">
            {card.isEnabled
              ? `Fecha dia ${card.closingDay} · vence dia ${card.paymentDay}`
              : "Desativado · falta quitar"}
          </p>
        </div>
        {card.isEnabled ? (
          <>
            <button
              type="button"
              onClick={onEdit}
              aria-label={`Editar ${card.name}`}
              className={ICON_BUTTON}
            >
              <Pencil size={16} />
            </button>
            <button
              type="button"
              onClick={onDisable}
              aria-label={`Remover ${card.name}`}
              className={ICON_BUTTON}
            >
              <Trash2 size={16} />
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onEnable}
            aria-label={`Reativar ${card.name}`}
            className={ICON_BUTTON}
          >
            <RotateCcw size={16} />
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={onSelect}
        aria-expanded={isSelected}
        aria-label={`Ver faturas de ${card.name}`}
        className="w-full text-left px-4 pt-3 pb-4 rounded-card"
      >
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-text-muted">
              Fatura de {formatMonthYear(focus.month, focus.year)}
            </p>
            <p className="text-2xl font-bold text-text-primary">
              {formatBRL(amountCents)}
            </p>
            <p className="text-xs text-text-secondary mt-0.5">
              Vence em {formatEnvelopeDate(focus.dueDate)}
            </p>
          </div>
          <InvoiceStatusBadge
            status={focus.status}
            isOverdue={focus.isOverdue}
          />
        </div>

        {showsOlderInvoice && (
          <p className="text-xs text-text-secondary mt-2">
            {card.payableCount > 1 &&
              `${pluralize(card.payableCount, "fatura", "faturas")} a pagar · `}
            Fatura atual ({formatMonthYear(current.month, current.year)}):{" "}
            {formatBRL(current.totalCents)}
          </p>
        )}

        <LimitUsage card={card} />
      </button>
    </article>
  );
}

function LimitUsage({ card }: { card: CardSummary }): JSX.Element {
  const { creditLimitCents, availableLimitCents, usedLimitCents } = card;
  if (creditLimitCents === null || availableLimitCents === null)
    return (
      <p className="text-xs text-text-muted mt-3">
        Limite usado: {formatBRL(usedLimitCents)}
      </p>
    );
  const isOver = availableLimitCents < 0;
  const percent =
    creditLimitCents > 0
      ? Math.min(100, (usedLimitCents / creditLimitCents) * 100)
      : 100;
  return (
    <div className="mt-3">
      <div
        aria-hidden="true"
        className="h-1 rounded-button bg-surface-elevated overflow-hidden"
      >
        <div
          className={cn("h-full", isOver ? "bg-status-error" : "bg-accent")}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="flex flex-wrap justify-between gap-x-3 text-xs mt-1.5">
        <span className="text-text-muted">
          Usado: {formatBRL(usedLimitCents)}
        </span>
        <span className={isOver ? "text-status-error" : "text-text-secondary"}>
          {isOver
            ? `Passou do limite em ${formatBRL(-availableLimitCents)}`
            : `Disponível: ${formatBRL(availableLimitCents)}`}
        </span>
      </div>
    </div>
  );
}
