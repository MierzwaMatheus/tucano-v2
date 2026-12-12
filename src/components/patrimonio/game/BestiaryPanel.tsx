import type { JSX } from "react";
import type { BestiaryEntry, BestiaryView } from "../../../../convex/patrimonio/types";
import { cn } from "../../../lib/utils";
import { BlueprintPanel } from "./blueprint";
import { Creature } from "./Creature";

function Row({ week, season, scopeLabel }: { week: BestiaryEntry; season: BestiaryEntry; scopeLabel: string }): JSX.Element {
  const seen = season.total > 0 || week.total > 0;
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-card border p-3",
        seen ? "border-border" : "border-dashed border-border",
      )}
    >
      <Creature trigger={week.trigger} active={week.total > 0} />
      <div className="min-w-0 flex-1">
        <p className={cn("font-semibold", seen ? "text-text-primary" : "text-text-muted")}>
          {seen ? (week.total > 0 ? week.creature : season.creature) : "Ainda não apareceu"}
        </p>
        <p className="text-xs text-text-muted">
          {scopeLabel}: {season.total} {season.total === 1 ? "aparição" : "aparições"}, segurou {season.heldCount}
        </p>
      </div>
      <div className="text-right">
        <p className="text-2xl font-bold text-text-primary leading-none">{week.total}</p>
        <p className="text-xs text-text-muted">na semana</p>
        {week.total > 0 && (
          <p className="text-xs text-text-secondary">
            segurou <span className="font-semibold text-accent">{week.heldCount}</span> · comprou {week.boughtCount}
          </p>
        )}
      </div>
    </li>
  );
}

export function BestiaryPanel({ bestiary }: { bestiary: BestiaryView }): JSX.Element {
  const scopeLabel = bestiary.scope === "season" ? "Na temporada" : "Desde o início";
  return (
    <div className="space-y-3">
      <BlueprintPanel>
        <p className="text-xs uppercase tracking-wide text-text-muted">Maior vilão da semana</p>
        <p className={cn("text-lg font-bold", bestiary.villain ? "text-text-primary" : "text-text-muted")}>
          {bestiary.villain
            ? `${bestiary.villain.creature} (${bestiary.villain.total})`
            : "Nenhuma criatura nos últimos 7 dias"}
        </p>
      </BlueprintPanel>
      <ul className="space-y-2">
        {bestiary.weekEntries.map((week) => {
          const season = bestiary.entries.find((e) => e.trigger === week.trigger) ?? week;
          return <Row key={week.trigger} week={week} season={season} scopeLabel={scopeLabel} />;
        })}
      </ul>
    </div>
  );
}
