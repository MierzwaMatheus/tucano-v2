import type { JSX } from "react";
import { cn } from "../../lib/utils";

const WARNING_PERCENT = 80;

interface Props {
  label: string;
  usedCents: number;
  limitCents: number;
}

export function LimitBar({ label, usedCents, limitCents }: Props): JSX.Element {
  const percent = Math.floor((usedCents * 100) / limitCents);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.min(percent, 100)}
      aria-valuetext={`${percent}% do limite`}
      className="h-1.5 rounded-full bg-surface-elevated overflow-hidden"
    >
      <div
        className={cn(
          "h-full rounded-full",
          usedCents > limitCents
            ? "bg-status-error"
            : percent >= WARNING_PERCENT
              ? "bg-status-warning"
              : "bg-accent",
        )}
        style={{ width: `${Math.min(percent, 100)}%` }}
      />
    </div>
  );
}
