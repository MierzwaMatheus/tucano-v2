import { useEffect, useState, type JSX } from "react";
import { cn } from "../../../lib/utils";

export interface AnchorTab {
  id: string;
  label: string;
}

interface Props {
  tabs: AnchorTab[];
  label: string;
  className?: string;
}

const SPY_MARGIN = "-30% 0px -60% 0px";

export function AnchorTabs({ tabs, label, className }: Props): JSX.Element {
  const [active, setActive] = useState(tabs[0]?.id ?? "");

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((e) => e.isIntersecting);
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: SPY_MARGIN },
    );
    for (const tab of tabs) {
      const el = document.getElementById(tab.id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [tabs]);

  return (
    <nav
      aria-label={label}
      className={cn(
        "sticky top-14 z-10 -mx-4 border-b border-border-subtle bg-surface-page px-4",
        className,
      )}
    >
      <ul className="m-0 flex list-none gap-5 overflow-x-auto p-0">
        {tabs.map((tab) => (
          <li key={tab.id} className="shrink-0">
            <a
              href={`#${tab.id}`}
              onClick={() => setActive(tab.id)}
              aria-current={active === tab.id ? "location" : undefined}
              className={cn(
                "flex min-h-11 items-center border-b-2 text-sm font-medium transition-colors",
                active === tab.id
                  ? "border-accent text-accent"
                  : "border-transparent text-text-muted hover:text-text-secondary",
              )}
            >
              {tab.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
