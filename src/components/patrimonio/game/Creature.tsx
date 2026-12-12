import type { JSX } from "react";
import type { WishTrigger } from "../../../../convex/patrimonio/types";
import { cn } from "../../../lib/utils";

const PATHS: Record<WishTrigger, JSX.Element> = {
  tedio: (
    <>
      <circle cx="24" cy="22" r="12" />
      <path d="M17 21h5M26 21h5M20 29q4-2 8 0" />
      <path d="M36 10a5 5 0 1 0 4 8 6 6 0 0 1-4-8z" />
      <path d="M14 34l-3 8M34 34l3 8" />
    </>
  ),
  estresse: (
    <>
      <path d="M10 40q2-24 14-28q12 4 14 28q-4-3-7 0q-3-3-7 0q-4-3-7 0q-4-3-7 0z" />
      <path d="M18 22l4 2M30 22l-4 2M20 31q4-3 8 0" />
      <path d="M16 6l2 4M24 4v4M32 6l-2 4" />
    </>
  ),
  anuncio: (
    <>
      <path d="M8 22l18-8v20l-18-8z" />
      <path d="M26 16h6a4 4 0 0 1 0 8h-6" />
      <path d="M12 26l3 12h5l-2-10" />
      <path d="M38 12l4-3M40 20h5M38 28l4 3" />
    </>
  ),
  outro: (
    <>
      <path d="M12 38q-4-16 12-24q16 8 12 24z" />
      <circle cx="20" cy="26" r="1.5" />
      <circle cx="28" cy="26" r="1.5" />
      <path d="M22 9q2-4 4 0" />
      <path d="M24 32v1" />
    </>
  ),
};

export function Creature({
  trigger,
  active,
}: {
  trigger: WishTrigger;
  active: boolean;
}): JSX.Element {
  return (
    <svg
      viewBox="0 0 48 48"
      aria-hidden="true"
      className={cn("h-12 w-12 flex-shrink-0", active ? "text-accent" : "text-text-muted")}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeDasharray={active ? undefined : "3 3"}
    >
      {PATHS[trigger]}
    </svg>
  );
}
