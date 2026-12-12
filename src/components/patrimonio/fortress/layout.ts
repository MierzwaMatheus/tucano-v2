import type { FortressView } from "../../../../convex/patrimonio/types";

export const VIEW_W = 342;
export const VIEW_H = 240;
export const GROUND_Y = 210;
export const WALL_X = 64;
export const COURSE_H = 10;
export const COURSES = 9;
export const WALL_TOP = GROUND_Y - COURSE_H * COURSES;
export const MERLON_H = 10;
export const BRICK_W = 22;
export const TOWER_W = 36;
export const TOWER_GAP = 4;
export const TOWER_TOP = 80;
export const TOWER_LEVELS = 10;
export const MAX_TOWERS = 3;
const RIGHT_EDGE = 326;
const WALL_RIGHT_WITHOUT_TOWERS = 290;

export type Lit = "solid" | "drained" | "planned";
export type TowerState = "completed" | "building" | "planned";
type Goal = FortressView["goals"][number];

export interface TowerPlan {
  goal: Goal;
  x: number;
  state: TowerState;
  levels: Lit[];
}

export interface FortressPlanLayout {
  empty: boolean;
  hasReserve: boolean;
  wallRight: number;
  courses: Lit[];
  builtCourses: number;
  wallComplete: boolean;
  gateX: number;
  towers: TowerPlan[];
  hiddenGoals: number;
  vaultLevel: number;
}

export function unitsFor(pct: number, units: number): number {
  if (!(pct > 0)) return 0;
  return Math.min(units, Math.max(1, Math.round((pct / 100) * units)));
}

export function litUnits(builtPct: number, currentPct: number, units: number): Lit[] {
  const built = unitsFor(builtPct, units);
  const current = Math.min(built, unitsFor(currentPct, units));
  return Array.from({ length: units }, (_, i) =>
    i < current ? "solid" : i < built ? "drained" : "planned",
  );
}

function towerState(goal: Goal): TowerState {
  if (goal.status === "completed") return "completed";
  if (goal.status === "active" && goal.builtPct > 0) return "building";
  return "planned";
}

function towerPriority(goal: Goal): number {
  if (goal.status === "active") return 0;
  if (goal.status === "completed") return 1;
  return 2;
}

export function layoutFortress(view: FortressView): FortressPlanLayout {
  const hasReserve = view.reserve.potId !== null;
  const visible = [...view.goals]
    .sort((a, b) => towerPriority(a) - towerPriority(b))
    .slice(0, MAX_TOWERS);
  const towersWidth =
    visible.length === 0 ? 0 : visible.length * TOWER_W + (visible.length - 1) * TOWER_GAP;
  const wallRight = visible.length === 0 ? WALL_RIGHT_WITHOUT_TOWERS : RIGHT_EDGE - towersWidth;
  const courses = hasReserve
    ? litUnits(view.reserve.builtPct, view.reserve.currentPct, COURSES)
    : litUnits(0, 0, COURSES);
  const builtCourses = courses.filter((c) => c !== "planned").length;
  const totalTarget =
    view.reserve.targetCents + view.goals.reduce((sum, g) => sum + g.targetCents, 0);

  return {
    empty: !hasReserve && view.goals.length === 0,
    hasReserve,
    wallRight,
    courses,
    builtCourses,
    wallComplete: hasReserve && view.reserve.builtPct >= 100,
    gateX: Math.round((WALL_X + wallRight) / 2),
    towers: visible.map((goal, i) => {
      const state = towerState(goal);
      return {
        goal,
        x: wallRight + i * (TOWER_W + TOWER_GAP),
        state,
        levels:
          state === "completed"
            ? litUnits(100, goal.currentPct, TOWER_LEVELS)
            : state === "building"
              ? litUnits(goal.builtPct, goal.currentPct, TOWER_LEVELS)
              : litUnits(0, 0, TOWER_LEVELS),
      };
    }),
    hiddenGoals: Math.max(0, view.goals.length - visible.length),
    vaultLevel: totalTarget > 0 ? Math.min(1, view.vaultCents / totalTarget) : 0,
  };
}
