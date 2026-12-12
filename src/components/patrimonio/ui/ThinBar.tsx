import type { JSX } from "react";
import { cn } from "../../../lib/utils";
import { clampPct } from "./money";

interface Props {
  value: number;
  marker?: number;
  label: string;
  className?: string;
}

export function ThinBar({ value, marker, label, className }: Props): JSX.Element {
  const pct = clampPct(value);
  const markerPct = marker === undefined ? undefined : clampPct(marker);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      className={cn("relative h-1.5 w-full rounded-full bg-border", className)}
    >
      {markerPct !== undefined && markerPct > pct && (
        <div
          className="absolute inset-y-0 left-0 rounded-full border border-accent bg-accent-faint"
          style={{ width: `${markerPct}%` }}
        />
      )}
      <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${pct}%` }} />
    </div>
  );
}
