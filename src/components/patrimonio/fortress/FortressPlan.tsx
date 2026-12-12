import type { CSSProperties, JSX } from "react";
import type { FortressView } from "../../../../convex/patrimonio/types";
import { cn } from "../../../lib/utils";
import { formatMoney } from "../ui/money";
import { fortressAriaLabel } from "./describe";
import {
  BRICK_W,
  COURSE_H,
  GROUND_Y,
  MERLON_H,
  TOWER_LEVELS,
  TOWER_TOP,
  TOWER_W,
  VIEW_H,
  VIEW_W,
  WALL_TOP,
  WALL_X,
  layoutFortress,
  type Lit,
  type TowerPlan,
} from "./layout";

interface Props {
  view: FortressView;
  className?: string;
}

const DASH = "3 3";
const DASH_FINE = "2 2";
const GATE_HALF = 15;
const COTA_X = 52;
const LABEL_MAX = 18;
const LABEL_CLEARANCE = 12;
const TOWER_LEVEL_H = (GROUND_Y - TOWER_TOP) / TOWER_LEVELS;
const STEP_DELAY_MS = 70;

const TEXT = "font-sans text-annotation";
const LINE = "stroke-blueprint-line";
const PLANNED = "fill-none stroke-blueprint-planned";
const LIT_FILL: Record<Exclude<Lit, "planned">, string> = {
  solid: "fill-accent-fill",
  drained: "fill-accent-faint",
};

function shortName(name: string): string {
  const upper = name.toUpperCase();
  return upper.length > LABEL_MAX ? `${upper.slice(0, LABEL_MAX - 1)}…` : upper;
}

function delay(step: number): CSSProperties {
  return { animationDelay: `${step * STEP_DELAY_MS}ms` };
}

function Ground(): JSX.Element {
  const hatch = [];
  for (let x = 12; x < VIEW_W - 8; x += 10) {
    hatch.push(
      <line key={x} x1={x} y1={GROUND_Y} x2={x - 6} y2={GROUND_Y + 6} className="stroke-blueprint-planned" strokeWidth={0.6} />,
    );
  }
  return (
    <g>
      <line x1={8} y1={GROUND_Y} x2={VIEW_W - 8} y2={GROUND_Y} className={LINE} strokeWidth={1} />
      {hatch}
    </g>
  );
}

function Merlons({
  x0,
  x1,
  y,
  width,
  step,
  lit,
}: {
  x0: number;
  x1: number;
  y: number;
  width: number;
  step: number;
  lit: boolean;
}): JSX.Element {
  const items = [];
  for (let x = x0; x + width <= x1; x += step) {
    items.push(
      <rect
        key={x}
        x={x}
        y={y - MERLON_H}
        width={width}
        height={MERLON_H}
        className={lit ? "fill-accent-fill stroke-accent" : PLANNED}
        strokeWidth={1}
        strokeDasharray={lit ? undefined : DASH_FINE}
      />,
    );
  }
  return <g>{items}</g>;
}

function Walls({
  courses,
  wallRight,
  wallComplete,
}: {
  courses: Lit[];
  wallRight: number;
  wallComplete: boolean;
}): JSX.Element {
  const width = wallRight - WALL_X;
  const built = courses.filter((c) => c !== "planned").length;
  const builtTop = GROUND_Y - built * COURSE_H;
  return (
    <g>
      {built < courses.length && (
        <rect
          x={WALL_X}
          y={WALL_TOP}
          width={width}
          height={builtTop - WALL_TOP}
          className={PLANNED}
          strokeWidth={1}
          strokeDasharray={DASH}
        />
      )}
      {courses.map((state, r) => {
        if (state === "planned") return null;
        const y = GROUND_Y - (r + 1) * COURSE_H;
        const offset = r % 2 === 0 ? 0 : BRICK_W / 2;
        const joints = [];
        for (let x = WALL_X + offset + BRICK_W; x < wallRight; x += BRICK_W) joints.push(x);
        return (
          <g key={r} data-course={state} className="motion-safe:animate-light-up" style={delay(r)}>
            <rect x={WALL_X} y={y} width={width} height={COURSE_H} className={cn(LIT_FILL[state], "stroke-accent")} strokeWidth={1} />
            {joints.map((x) => (
              <line
                key={x}
                x1={x}
                y1={y}
                x2={x}
                y2={y + COURSE_H}
                className="stroke-accent"
                strokeWidth={state === "solid" ? 0.8 : 0.5}
                strokeDasharray={state === "solid" ? undefined : DASH_FINE}
              />
            ))}
          </g>
        );
      })}
      <Merlons x0={WALL_X} x1={wallRight} y={WALL_TOP} width={12} step={BRICK_W * 2} lit={wallComplete} />
    </g>
  );
}

function Gate({ x, lit }: { x: number; lit: boolean }): JSX.Element {
  return (
    <path
      d={`M${x - GATE_HALF} ${GROUND_Y} V${GROUND_Y - 24} Q${x} ${GROUND_Y - 38} ${x + GATE_HALF} ${GROUND_Y - 24} V${GROUND_Y}`}
      className={lit ? "fill-surface-page stroke-accent" : "fill-surface-page stroke-blueprint-planned"}
      strokeWidth={1.2}
      strokeDasharray={lit ? undefined : DASH}
    />
  );
}

function Flag({ x, lit }: { x: number; lit: boolean }): JSX.Element {
  const top = TOWER_TOP - MERLON_H - 20;
  return (
    <g data-flag={lit ? "lit" : "planned"} className={lit ? "motion-safe:animate-light-up" : undefined}>
      <line
        x1={x}
        y1={TOWER_TOP - MERLON_H}
        x2={x}
        y2={top}
        className={lit ? "stroke-accent" : "stroke-blueprint-planned"}
        strokeWidth={1}
        strokeDasharray={lit ? undefined : DASH_FINE}
      />
      <path
        d={`M${x} ${top} L${x + 16} ${top + 5} L${x} ${top + 10}`}
        className={lit ? "fill-accent-fill stroke-accent" : PLANNED}
        strokeWidth={1}
        strokeDasharray={lit ? undefined : DASH_FINE}
      />
    </g>
  );
}

function Tower({ tower, index }: { tower: TowerPlan; index: number }): JSX.Element {
  const built = tower.levels.filter((l) => l !== "planned").length;
  const builtTop = GROUND_Y - built * TOWER_LEVEL_H;
  const lit = tower.state === "completed";
  return (
    <g data-tower={tower.state}>
      <title>{tower.goal.name}</title>
      {built < TOWER_LEVELS && (
        <rect
          x={tower.x}
          y={TOWER_TOP}
          width={TOWER_W}
          height={builtTop - TOWER_TOP}
          className={PLANNED}
          strokeWidth={1}
          strokeDasharray={DASH}
        />
      )}
      {tower.levels.map((state, i) =>
        state === "planned" ? null : (
          <rect
            key={i}
            x={tower.x}
            y={GROUND_Y - (i + 1) * TOWER_LEVEL_H}
            width={TOWER_W}
            height={TOWER_LEVEL_H}
            className={cn(LIT_FILL[state], "stroke-accent motion-safe:animate-light-up")}
            style={delay(i + index * 2)}
            strokeWidth={1}
          />
        ),
      )}
      <Merlons x0={tower.x + 2} x1={tower.x + TOWER_W} y={TOWER_TOP} width={8} step={12} lit={lit} />
      <Flag x={tower.x + TOWER_W / 2} lit={lit} />
    </g>
  );
}

function towerStatus(tower: TowerPlan): string {
  if (tower.state === "completed") return "CONCLUÍDA";
  if (tower.state === "building") return `${tower.goal.builtPct}%`;
  return "EM PLANTA";
}

function Cota({
  months,
  builtPct,
  builtCourses,
  hasReserve,
}: {
  months: number;
  builtPct: number;
  builtCourses: number;
  hasReserve: boolean;
}): JSX.Element {
  const builtTop = GROUND_Y - builtCourses * COURSE_H;
  const monthsY = hasReserve && builtTop - WALL_TOP < LABEL_CLEARANCE ? WALL_TOP - 6 : WALL_TOP + 3;
  return (
    <g>
      <line x1={COTA_X} y1={WALL_TOP} x2={COTA_X} y2={GROUND_Y} className={LINE} strokeWidth={0.8} />
      <line x1={COTA_X - 5} y1={WALL_TOP} x2={COTA_X + 5} y2={WALL_TOP} className={LINE} strokeWidth={1} />
      <line x1={COTA_X - 5} y1={GROUND_Y} x2={COTA_X + 5} y2={GROUND_Y} className={LINE} strokeWidth={1} />
      <text x={COTA_X - 8} y={monthsY} textAnchor="end" className={cn(TEXT, "fill-blueprint-line")}>
        {`${months} MESES`}
      </text>
      {hasReserve && (
        <g>
          <line x1={COTA_X} y1={builtTop} x2={COTA_X} y2={GROUND_Y} className="stroke-accent" strokeWidth={2} />
          <line x1={COTA_X - 5} y1={builtTop} x2={COTA_X + 5} y2={builtTop} className="stroke-accent" strokeWidth={1} />
          <text x={COTA_X - 8} y={builtTop + 3} textAnchor="end" className={cn(TEXT, "fill-accent font-bold")}>
            {`${builtPct}%`}
          </text>
        </g>
      )}
    </g>
  );
}

function Pennants({ names, wallRight }: { names: string[]; wallRight: number }): JSX.Element {
  const slots: number[] = [];
  for (let x = WALL_X; x + 12 <= wallRight; x += BRICK_W * 2) slots.push(x);
  return (
    <g>
      {names.slice(0, slots.length).map((name, i) => {
        const x = slots[i] + 6;
        const top = WALL_TOP - MERLON_H - 12;
        return (
          <g key={name + i} className="motion-safe:animate-light-up">
            <title>{name}</title>
            <line x1={x} y1={WALL_TOP - MERLON_H} x2={x} y2={top} className="stroke-accent" strokeWidth={0.8} />
            <path d={`M${x} ${top} L${x + 8} ${top + 3} L${x} ${top + 6}`} className="fill-accent-fill stroke-accent" strokeWidth={0.8} />
          </g>
        );
      })}
    </g>
  );
}

function Vault({ x, level, cents }: { x: number; level: number; cents: number }): JSX.Element {
  const inner = 14;
  const height = Math.round(inner * level * 10) / 10;
  return (
    <g data-vault={Math.round(level * 100)}>
      <rect x={x - 25} y={GROUND_Y + 10} width={50} height={16} rx={2} className="fill-none stroke-accent" strokeWidth={1} />
      {height > 0 && (
        <rect
          x={x - 24}
          y={GROUND_Y + 11 + inner - height}
          width={48}
          height={height}
          className="fill-accent-vault motion-safe:animate-light-up"
        />
      )}
      <text x={x + 30} y={GROUND_Y + 22} className={cn(TEXT, "fill-blueprint-line")}>
        {`COFRE · ${formatMoney(cents)}`}
      </text>
    </g>
  );
}

export function FortressPlan({ view, className }: Props): JSX.Element {
  const plan = layoutFortress(view);
  const builtTop = GROUND_Y - plan.builtCourses * COURSE_H;
  const reserveLit = plan.builtCourses > 0;
  const primary = plan.towers[0];
  const calloutX = WALL_X + 16;

  return (
    <svg
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      width="100%"
      role="img"
      aria-label={fortressAriaLabel(view)}
      className={cn("block h-auto w-full", className)}
    >
      <Ground />
      <Walls courses={plan.courses} wallRight={plan.wallRight} wallComplete={plan.wallComplete} />
      <Gate x={plan.gateX} lit={reserveLit} />
      {plan.towers.map((tower, i) => (
        <Tower key={tower.goal.potId} tower={tower} index={i} />
      ))}
      <Pennants names={view.decorations} wallRight={plan.wallRight} />
      <Cota
        months={view.reserve.reserveMonths}
        builtPct={view.reserve.builtPct}
        builtCourses={plan.builtCourses}
        hasReserve={plan.hasReserve}
      />

      {plan.empty ? (
        <g>
          <rect x={WALL_X} y={GROUND_Y - COURSE_H} width={12} height={COURSE_H} className={PLANNED} strokeWidth={1} strokeDasharray={DASH_FINE} />
          <line x1={WALL_X + 6} y1={GROUND_Y - COURSE_H} x2={VIEW_W / 2} y2={64} className={LINE} strokeWidth={0.8} />
          <circle cx={WALL_X + 6} cy={GROUND_Y - 5} r={2} className="fill-blueprint-line" />
          <text x={VIEW_W / 2} y={60} textAnchor="middle" className={cn(TEXT, "fill-blueprint-line")}>
            CRIE A RESERVA PARA LANÇAR A PEDRA FUNDAMENTAL
          </text>
        </g>
      ) : (
        <g>
          <line
            x1={calloutX}
            y1={reserveLit ? builtTop + 5 : GROUND_Y - 5}
            x2={calloutX}
            y2={WALL_TOP - 25}
            className={reserveLit ? "stroke-accent" : LINE}
            strokeWidth={0.8}
          />
          <circle cx={calloutX} cy={reserveLit ? builtTop + 5 : GROUND_Y - 5} r={2} className={reserveLit ? "fill-accent" : "fill-blueprint-line"} />
          <text x={calloutX - 4} y={WALL_TOP - 28} className={cn(TEXT, reserveLit ? "fill-accent" : "fill-blueprint-line")}>
            {plan.hasReserve ? "MURALHAS · RESERVA" : "MURALHAS · EM PLANTA"}
          </text>
        </g>
      )}

      {primary && (
        <g>
          <line x1={primary.x} y1={TOWER_TOP + 30} x2={primary.x - 6} y2={TOWER_TOP - 17} className={LINE} strokeWidth={0.8} />
          <text x={primary.x - 8} y={TOWER_TOP - 20} textAnchor="end" className={cn(TEXT, primary.state === "planned" ? "fill-blueprint-line" : "fill-accent")}>
            {`TORRE · ${shortName(primary.goal.name)} · ${towerStatus(primary)}`}
          </text>
        </g>
      )}

      {!plan.empty && <Vault x={plan.gateX} level={plan.vaultLevel} cents={view.vaultCents} />}

      {plan.hiddenGoals > 0 && (
        <text x={VIEW_W - 12} y={GROUND_Y + 22} textAnchor="end" className={cn(TEXT, "fill-blueprint-planned")}>
          {`+${plan.hiddenGoals} ${plan.hiddenGoals === 1 ? "META" : "METAS"}`}
        </text>
      )}
    </svg>
  );
}
