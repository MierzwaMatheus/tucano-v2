import type { JSX, ReactNode } from "react";
import { cn } from "../../../lib/utils";
import { Eyebrow } from "./Eyebrow";

interface Props {
  value: ReactNode;
  label?: ReactNode;
  caption?: ReactNode;
  size?: "md" | "lg" | "xl";
  tone?: "default" | "accent";
  captionTone?: "default" | "accent";
  className?: string;
}

const SIZES = {
  md: "text-lg",
  lg: "text-2xl",
  xl: "text-4xl",
} as const;

export function BigNumber({
  value,
  label,
  caption,
  size = "xl",
  tone = "default",
  captionTone = "default",
  className,
}: Props): JSX.Element {
  return (
    <div className={cn("flex flex-col gap-0.5", className)}>
      {label && <Eyebrow>{label}</Eyebrow>}
      <p
        className={cn(
          "m-0 font-extrabold tracking-tight tabular-nums leading-tight",
          SIZES[size],
          tone === "accent" ? "text-accent" : "text-text-primary",
        )}
      >
        {value}
      </p>
      {caption && (
        <p
          className={cn(
            "m-0 text-xs",
            captionTone === "accent" ? "text-accent font-semibold" : "text-text-secondary",
          )}
        >
          {caption}
        </p>
      )}
    </div>
  );
}
