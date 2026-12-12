import type { JSX } from "react";
import { Lock } from "lucide-react";
import type { SeasonView } from "../../../../convex/patrimonio/types";
import { cn } from "../../../lib/utils";
import { BlueprintPanel, formatDay } from "./blueprint";

export function SeasonPanel({ season }: { season: SeasonView }): JSX.Element {
  const owned = new Set(season.rewards.filter((r) => r.kind === "item").map((r) => r.name));
  const unlocked = season.chapters.filter((c) => c.unlockedAt !== null).length;
  return (
    <div className="space-y-4">
      <BlueprintPanel>
        <p className="text-xs uppercase tracking-wide text-text-muted">
          Temporada {season.number} · até {formatDay(season.endsAt)}
        </p>
        <p className="text-xl font-bold text-text-primary">{season.title}</p>
        <p className="text-sm text-text-secondary">
          Chefe: <span className="font-semibold text-accent">{season.boss}</span>
        </p>
      </BlueprintPanel>
      <div>
        <p className="mb-2 font-semibold text-text-primary">
          Capítulos <span className="text-sm font-normal text-text-muted">{unlocked}/{season.chapters.length}</span>
        </p>
        {season.chapters.length === 0 ? (
          <p className="text-sm text-text-muted">Sem capítulos nesta temporada.</p>
        ) : (
          <ol className="space-y-2">
            {season.chapters.map((c, i) => {
              const open = c.unlockedAt !== null;
              return (
                <li
                  key={`${i}-${c.title}`}
                  className={cn("rounded-card border p-3", open ? "border-accent" : "border-dashed border-border")}
                >
                  <p className={cn("font-semibold", open ? "text-text-primary" : "text-text-muted")}>
                    {i + 1}. {c.title}
                  </p>
                  {open ? (
                    <p className="mt-1 whitespace-pre-line text-sm text-text-secondary">{c.text}</p>
                  ) : (
                    <p className="mt-1 flex items-center gap-1 text-xs text-text-muted">
                      <Lock size={12} aria-hidden="true" /> Sai num baú da revisão.
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
      {season.items.length > 0 && (
        <div>
          <p className="mb-2 font-semibold text-text-primary">Itens</p>
          <ul className="flex flex-wrap gap-2">
            {season.items.map((item) => (
              <li
                key={item.name}
                title={item.description ?? undefined}
                className={cn(
                  "rounded-button border px-2.5 py-1 text-xs",
                  owned.has(item.name) ? "border-accent text-accent" : "border-dashed border-border text-text-muted",
                )}
              >
                {item.name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function ChronicleBook({ seasons }: { seasons: SeasonView[] }): JSX.Element {
  if (seasons.length === 0) {
    return <p className="text-sm text-text-muted">O livro de crônicas ganha a primeira página quando uma temporada terminar.</p>;
  }
  return (
    <ol className="space-y-3">
      {seasons.map((s) => (
        <li key={s.id} className="border-l border-border pl-3">
          <p className="text-xs text-text-muted">
            Temporada {s.number} · {formatDay(s.startsAt)} a {formatDay(s.endsAt)}
          </p>
          <p className="font-semibold text-text-primary">{s.title}</p>
          {s.chronicle.map((entry) => (
            <p key={entry.at} className="text-sm text-text-secondary">{entry.text}</p>
          ))}
        </li>
      ))}
    </ol>
  );
}
