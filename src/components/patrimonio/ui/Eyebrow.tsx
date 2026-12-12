import type { JSX, ReactNode } from "react";
import { cn } from "../../../lib/utils";

interface Props {
  children: ReactNode;
  tone?: "default" | "accent";
  className?: string;
}

export function Eyebrow({ children, tone = "default", className }: Props): JSX.Element {
  return (
    <p
      className={cn(
        "m-0 text-eyebrow font-medium uppercase",
        tone === "accent" ? "text-accent" : "text-text-secondary",
        className,
      )}
    >
      {children}
    </p>
  );
}
