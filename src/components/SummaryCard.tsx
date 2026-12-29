import { ReactElement, ReactNode } from "react";
import { cn } from "../lib/utils";
import { formatBRL } from "../lib/currency";
import { SUMMARY_LABELS } from "../lib/ui-strings";

interface Props {
  label: string;
  value: number;
  color: string;
  forecast?: number;
  icon?: ReactNode;
  iconBackground?: string;
  children?: ReactNode;
}

export function SummaryCard({
  label,
  value,
  color,
  forecast,
  icon,
  iconBackground,
  children,
}: Props): ReactElement {
  return (
    <div
      data-summary-card
      className="h-full bg-surface-card rounded-card border border-border-subtle shadow-card p-4"
    >
      {icon && (
        <div
          className={cn(
            "inline-flex p-2 rounded-button mb-2",
            iconBackground,
            color,
          )}
        >
          {icon}
        </div>
      )}
      <div className="text-xs text-text-muted mb-0.5">{label}</div>
      <div className={cn("font-bold text-lg", color)}>{formatBRL(value)}</div>
      {forecast !== undefined && forecast !== value && (
        <div
          className={cn(
            "text-xs mt-0.5",
            forecast < 0 ? "text-status-error" : "text-text-muted",
          )}
        >
          {`${SUMMARY_LABELS.FORECAST} ${formatBRL(forecast)}`}
        </div>
      )}
      {children}
    </div>
  );
}
