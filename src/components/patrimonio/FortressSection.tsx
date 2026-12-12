import type { JSX } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { FortressView } from "../../../convex/patrimonio/types";
import { SectionShell } from "./SectionShell";
import { FortressPlan } from "./fortress/FortressPlan";
import { Eyebrow } from "./ui/Eyebrow";
import { StatTile } from "./ui/StatTile";
import { ThinBar } from "./ui/ThinBar";
import { formatMoney } from "./ui/money";

type Goal = FortressView["goals"][number];

const FRAME =
  "rounded-input border border-border-subtle bg-surface-page bg-blueprint-grid bg-grid px-2 pt-3 pb-2";

function goalStatus(goal: Goal): string {
  if (goal.status === "completed") return "concluída";
  if (goal.status === "active" && goal.builtPct > 0) return `em obra · ${goal.builtPct}%`;
  return "em planta";
}

function primaryGoal(goals: Goal[]): Goal | null {
  return goals.find((g) => g.status === "active") ?? goals.find((g) => g.status === "queued") ?? goals[0] ?? null;
}

function potsCount(view: FortressView): number {
  return (view.reserve.potId ? 1 : 0) + view.goals.length;
}

function Towers({ goals }: { goals: Goal[] }): JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-col gap-3 p-0">
      {goals.map((goal) => (
        <li key={goal.potId} className="flex flex-col gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <p className="m-0 truncate text-sm font-medium text-text-primary">{goal.name}</p>
            <p className="m-0 shrink-0 text-xs tabular-nums text-text-secondary">
              {formatMoney(goal.balanceCents)} de {formatMoney(goal.targetCents)}
            </p>
          </div>
          <ThinBar
            value={goal.currentPct}
            marker={goal.builtPct}
            label={`Torre ${goal.name}: ${goalStatus(goal)}`}
          />
          <p className="m-0 text-xs text-text-muted">{goalStatus(goal)}</p>
        </li>
      ))}
    </ul>
  );
}

function Fortress({ view }: { view: FortressView }): JSX.Element {
  const { reserve } = view;
  const empty = reserve.potId === null && view.goals.length === 0;
  const tower = primaryGoal(view.goals);
  const count = potsCount(view);

  return (
    <div className="flex flex-col gap-4">
      <div className={FRAME}>
        <FortressPlan view={view} />
      </div>

      {empty ? (
        <div className="flex flex-col gap-3">
          <p className="m-0 text-sm text-text-secondary">
            A fortaleza começa pela reserva de emergência. Crie o pote e cada transferência vira uma fiada de muralha.
          </p>
          <a
            href="#potes"
            className="inline-flex min-h-11 items-center justify-center rounded-button border border-accent px-4 text-sm font-semibold text-accent transition-colors hover:bg-accent-subtle"
          >
            Criar a reserva
          </a>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <StatTile
              label="Muralhas"
              value={reserve.potId ? `${reserve.builtPct}%` : "—"}
              tone={reserve.builtPct > 0 ? "accent" : "default"}
              caption={
                reserve.potId
                  ? `${formatMoney(reserve.balanceCents)} de ${formatMoney(reserve.targetCents)}`
                  : "sem reserva"
              }
            />
            <StatTile
              label="Cofre"
              value={formatMoney(view.vaultCents)}
              caption={count === 1 ? "em 1 pote" : `em ${count} potes`}
            />
            <StatTile
              label="Torre"
              value={tower ? tower.name : "—"}
              caption={tower ? goalStatus(tower) : "sem meta"}
            />
          </div>
          {reserve.potId !== null && reserve.currentPct < reserve.builtPct && (
            <p className="m-0 text-xs text-text-secondary">
              O cofre da reserva está em {reserve.currentPct}%. A muralha continua de pé: o construído não cai.
            </p>
          )}
          {view.goals.length > 1 && <Towers goals={view.goals} />}
        </>
      )}

      {view.decorations.length > 0 && (
        <div className="flex flex-col gap-1">
          <Eyebrow>Decorações</Eyebrow>
          <p className="m-0 text-sm text-text-secondary">{view.decorations.join(" · ")}</p>
        </div>
      )}
    </div>
  );
}

export function FortressSection(): JSX.Element {
  const view = useQuery(api.patrimonio.fortress.getFortress);
  return (
    <SectionShell id="fortaleza" title="Fortaleza" eyebrow="Planta">
      {view === undefined ? (
        <div className={FRAME} aria-busy="true">
          <div className="aspect-plan w-full" />
          <span className="sr-only">Carregando a planta da fortaleza</span>
        </div>
      ) : (
        <Fortress view={view} />
      )}
    </SectionShell>
  );
}
