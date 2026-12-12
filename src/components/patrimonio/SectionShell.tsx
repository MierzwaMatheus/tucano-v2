import type { JSX, ReactNode } from "react";
import { cn } from "../../lib/utils";
import { Eyebrow } from "./ui/Eyebrow";

interface Props {
  title: string;
  children?: ReactNode;
  id?: string;
  eyebrow?: ReactNode;
  action?: ReactNode;
  variant?: "card" | "bare";
  className?: string;
}

export function SectionShell({
  title,
  children,
  id,
  eyebrow,
  action,
  variant = "card",
  className,
}: Props): JSX.Element {
  const headingId = id ? `${id}-title` : undefined;
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn(
        "flex scroll-mt-28 flex-col gap-3",
        variant === "card" && "rounded-card border border-border bg-surface-card p-4",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          {eyebrow && <Eyebrow>{eyebrow}</Eyebrow>}
          <h2 id={headingId} className="m-0 text-base font-semibold text-text-primary">
            {title}
          </h2>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
      {children ?? <p className="m-0 text-sm text-text-muted">Em breve.</p>}
    </section>
  );
}
