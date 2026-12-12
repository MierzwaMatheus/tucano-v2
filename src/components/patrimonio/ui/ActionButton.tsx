import type { ButtonHTMLAttributes, JSX } from "react";
import { cn } from "../../../lib/utils";

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "outline" | "quiet";
  block?: boolean;
}

const VARIANTS = {
  primary: "bg-accent text-surface-page hover:bg-accent-hover",
  outline: "border border-accent text-accent hover:bg-accent-subtle",
  quiet: "text-text-secondary hover:text-text-primary hover:bg-surface-elevated",
} as const;

export function ActionButton({
  variant = "primary",
  block = false,
  type = "button",
  className,
  ...rest
}: Props): JSX.Element {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-button px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50",
        VARIANTS[variant],
        block && "w-full",
        className,
      )}
      {...rest}
    />
  );
}
