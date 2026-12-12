import type { JSX, ReactNode } from "react";
import { cn } from "../../../lib/utils";
import { Eyebrow } from "./Eyebrow";

interface Props {
  label: ReactNode;
  value: ReactNode;
  caption?: ReactNode;
  tone?: "default" | "accent";
  className?: string;
}

export function StatTile({ label, value, caption, tone = "default", className }: Props): JSX.Element {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col rounded-card border border-border bg-surface-card p-3",
        className,
      )}
    >
      <Eyebrow>{label}</Eyebrow>
      <p
        className={cn(
          "m-0 mt-1 truncate text-base font-bold tabular-nums",
          tone === "accent" ? "text-accent" : "text-text-primary",
        )}
      >
        {value}
      </p>
      {caption && <p className="m-0 mt-0.5 truncate text-xs text-text-secondary">{caption}</p>}
    </div>
  );
}
