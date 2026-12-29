import type { JSX } from "react";
import { cn } from "../../lib/utils";
import { INVOICE_STATUS_LABELS, InvoiceStatus } from "../../lib/invoices";

interface Props {
  status: InvoiceStatus;
  isOverdue: boolean;
}

export function InvoiceStatusBadge({ status, isOverdue }: Props): JSX.Element {
  return (
    <span
      className={cn(
        "inline-block text-xs px-2 py-0.5 rounded-button whitespace-nowrap",
        isOverdue
          ? "bg-status-error/10 text-status-error"
          : status === "paid"
            ? "bg-accent-subtle text-accent"
            : status === "open"
              ? "bg-surface-elevated text-text-secondary"
              : "bg-status-warning/10 text-status-warning",
      )}
    >
      {INVOICE_STATUS_LABELS[status]}
      {isOverdue && " · vencida"}
    </span>
  );
}
