import type { JSX } from "react";

interface Props {
  pct: number;
  active: boolean;
}

export function ProgressBar({ pct, active }: Props): JSX.Element {
  const width = Math.min(100, Math.max(0, pct));
  return (
    <div
      role="progressbar"
      aria-valuenow={width}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-1 w-full rounded-input bg-border"
    >
      <div
        className={`h-1 rounded-input ${active ? "bg-accent" : "bg-text-muted"}`}
        style={{ width: `${width}%` }}
      />
    </div>
  );
}
