import { useId, type JSX, type ReactNode } from "react";
import { cn } from "../../../lib/utils";

export function BlueprintPanel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}): JSX.Element {
  const patternId = `grid-${useId().replace(/:/g, "")}`;
  return (
    <div className={cn("relative overflow-hidden rounded-card border border-border bg-surface-page", className)}>
      <svg aria-hidden="true" className="absolute inset-0 h-full w-full text-border-subtle">
        <defs>
          <pattern id={patternId} width="16" height="16" patternUnits="userSpaceOnUse">
            <path d="M16 0H0V16" fill="none" stroke="currentColor" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#${patternId})`} />
      </svg>
      <div className="relative p-4">{children}</div>
    </div>
  );
}

export function errorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  const match = /Uncaught (?:Convex)?Error: (.+?)(?:\n|$)/.exec(raw);
  if (match) return match[1].trim();
  if (raw.includes("Server Error")) return "Não deu certo agora. Tente de novo.";
  return raw;
}

export function formatDay(ms: number): string {
  return new Date(ms).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    timeZone: "America/Sao_Paulo",
  });
}
