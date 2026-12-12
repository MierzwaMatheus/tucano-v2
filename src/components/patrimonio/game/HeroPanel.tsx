import type { JSX } from "react";
import type { HeroView, XpAction } from "../../../../convex/patrimonio/types";
import { BlueprintPanel, formatDay } from "./blueprint";

export const XP_LABEL: Record<XpAction, string> = {
  wish_registered: "Vontade registrada",
  wish_held: "Vontade segurada",
  wish_given_up: "Desistiu de uma vontade",
  transfer_confirmed: "Transferência confirmada",
  balances_updated: "Saldos atualizados",
  review_done: "Revisão concluída",
  chest_opened: "Baú aberto",
  goal_completed: "Meta concluída",
  reserve_completed: "Reserva completa",
};

export function HeroPanel({ hero }: { hero: HeroView }): JSX.Element {
  const pct = hero.xpForNextLevel > 0
    ? Math.min(100, Math.round((hero.xpIntoLevel / hero.xpForNextLevel) * 100))
    : 0;
  const missing = hero.nextLevelXp - hero.xp;
  return (
    <div className="space-y-4">
      <BlueprintPanel>
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-wide text-text-muted">Nível</p>
            <p className="text-5xl font-bold text-accent leading-none">{hero.level}</p>
          </div>
          <div className="text-right">
            <p className="text-3xl font-bold text-text-primary leading-none">{hero.seasonEncountersWon}</p>
            <p className="text-xs text-text-muted mt-1">encontros vencidos na temporada</p>
          </div>
        </div>
        <div className="mt-4">
          <div
            role="progressbar"
            aria-label="XP até o próximo nível"
            aria-valuemin={0}
            aria-valuemax={hero.xpForNextLevel}
            aria-valuenow={hero.xpIntoLevel}
            className="h-2 rounded-full border border-border bg-surface-card overflow-hidden"
          >
            <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
          </div>
          <div className="flex justify-between text-xs text-text-muted mt-1">
            <span>{hero.xp} XP</span>
            <span>faltam {missing} XP para o nível {hero.level + 1}</span>
          </div>
        </div>
      </BlueprintPanel>
      {hero.recentEvents.length > 0 ? (
        <ul className="space-y-1">
          {hero.recentEvents.map((e, i) => (
            <li key={`${e.createdAt}-${i}`} className="flex justify-between text-sm">
              <span className="text-text-secondary">{XP_LABEL[e.action]}</span>
              <span className="text-text-muted">
                <span className="font-semibold text-accent">+{e.xp}</span> · {formatDay(e.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-text-muted">Seu primeiro XP vem quando você registrar uma vontade.</p>
      )}
    </div>
  );
}
