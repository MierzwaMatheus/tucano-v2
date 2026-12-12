import { useEffect, useState, type JSX } from "react";
import { cn } from "../../../lib/utils";

export function Chest({ open: target, animate = false }: { open: boolean; animate?: boolean }): JSX.Element {
  const [open, setOpen] = useState(animate ? false : target);
  useEffect(() => {
    if (!animate) {
      setOpen(target);
      return;
    }
    const frame = requestAnimationFrame(() => setOpen(target));
    return () => cancelAnimationFrame(frame);
  }, [animate, target]);
  return (
    <svg
      viewBox="0 0 64 48"
      aria-hidden="true"
      className={cn("h-16 w-20", open ? "text-accent" : "text-text-secondary")}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinejoin="round"
    >
      <path d="M8 24h48v18H8z" />
      <path d="M8 30h48M30 24v8h4v-8" />
      <g
        data-lid={open ? "open" : "closed"}
        className={cn(
          "origin-bottom-left [transform-box:fill-box] transition-transform duration-500 ease-out motion-reduce:transition-none",
          open && "-translate-y-1 -rotate-12",
        )}
      >
        <path d="M8 24q0-14 24-14t24 14z" />
        <path d="M20 13v11M44 13v11" />
      </g>
      {open && (
        <g className="motion-safe:animate-pulse">
          <path d="M32 4v4M22 6l2 3M42 6l-2 3" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
