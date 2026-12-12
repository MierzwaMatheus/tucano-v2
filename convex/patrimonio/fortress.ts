import { v } from "convex/values";
import { internalQuery, query, type DatabaseReader } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireUserId } from "../lib/ownership";
import { DEFAULT_RESERVE_MONTHS, fortressState } from "../lib/patrimonio";
import type { FortressView } from "./types";

const POT_LIMIT = 50;
const DECORATION_LIMIT = 20;

const GOAL_ORDER: Record<Doc<"savingsPots">["status"], number> = {
  completed: 0,
  active: 1,
  queued: 2,
  archived: 3,
};

function builtPctOf(pot: Doc<"savingsPots">): number {
  if (pot.targetCents <= 0) return 0;
  return Math.min(100, Math.max(0, Math.floor((pot.builtMaxCents * 100) / pot.targetCents)));
}

function byQueueOrder(a: Doc<"savingsPots">, b: Doc<"savingsPots">): number {
  const rank = GOAL_ORDER[a.status] - GOAL_ORDER[b.status];
  if (rank !== 0) return rank;
  if (a.status === "completed") return (a.completedAt ?? 0) - (b.completedAt ?? 0);
  return a.createdAt - b.createdAt;
}

export async function getFortressForUser(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<FortressView> {
  const reservePots = await db
    .query("savingsPots")
    .withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", "emergency"))
    .take(POT_LIMIT);
  const reserve =
    reservePots.find((p) => p.status === "active") ??
    reservePots.find((p) => p.status !== "archived") ??
    null;

  const goals = (
    await db
      .query("savingsPots")
      .withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", "goal"))
      .take(POT_LIMIT)
  )
    .filter((p) => p.status !== "archived")
    .sort(byQueueOrder);

  const decorations = await db
    .query("rewards")
    .withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", "decoration"))
    .take(DECORATION_LIMIT);

  const settings = await db
    .query("patrimonioSettings")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .unique();

  const state = fortressState({
    reserveBalance: reserve?.balanceCents ?? 0,
    reserveTarget: reserve?.targetCents ?? 0,
    goals: goals.map((g) => ({ id: g._id, balanceCents: g.balanceCents, targetCents: g.targetCents })),
    prevBuiltMax: {
      reservePct: reserve ? builtPctOf(reserve) : 0,
      goals: Object.fromEntries(
        goals.map((g) => [g._id, g.status === "completed" ? 100 : builtPctOf(g)]),
      ),
    },
  });

  return {
    reserve: {
      potId: reserve?._id ?? null,
      balanceCents: reserve?.balanceCents ?? 0,
      targetCents: reserve?.targetCents ?? 0,
      reserveMonths: settings?.reserveMonths ?? DEFAULT_RESERVE_MONTHS,
      builtPct: state.reserve.builtPct,
      currentPct: state.reserve.currentPct,
    },
    goals: goals.map((g, i) => ({
      potId: g._id,
      name: g.name,
      status: g.status,
      balanceCents: g.balanceCents,
      targetCents: g.targetCents,
      builtPct: state.goals[i].builtPct,
      currentPct: state.goals[i].currentPct,
    })),
    vaultCents: state.vaultCents,
    decorations: decorations.map((d) => d.name),
  };
}

export const getFortress = query({
  args: {},
  handler: async (ctx): Promise<FortressView> => {
    const userId = await requireUserId(ctx);
    return await getFortressForUser(ctx.db, userId);
  },
});

export const getFortressForAgent = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }): Promise<FortressView> =>
    await getFortressForUser(ctx.db, userId),
});

function money(cents: number): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })
    .format(cents / 100)
    .replace(/\s/g, " ");
}

function amountOf(balanceCents: number, targetCents: number): string {
  return `(${money(balanceCents)} de ${money(targetCents)})`;
}

function towerText(goal: FortressView["goals"][number]): string {
  if (goal.status === "completed") return `torre ${goal.name} concluída`;
  if (goal.status === "queued" || goal.builtPct === 0) return `torre ${goal.name} em planta`;
  const vault =
    goal.currentPct < goal.builtPct ? `, cofre da torre em ${goal.currentPct}%` : "";
  return `torre ${goal.name} em obra ${goal.builtPct}% ${amountOf(goal.balanceCents, goal.targetCents)}${vault}`;
}

export function describeFortress(view: FortressView): string {
  const { reserve } = view;
  if (reserve.potId === null && view.goals.length === 0) {
    return "Fortaleza em planta: crie a reserva de emergência para lançar a pedra fundamental.";
  }
  const parts: string[] = [];
  if (reserve.potId === null) {
    parts.push("Muralhas em planta (sem reserva de emergência)");
  } else if (reserve.currentPct < reserve.builtPct) {
    parts.push(
      `Muralhas ${reserve.builtPct}% construídas, cofre em ${reserve.currentPct}% ${amountOf(reserve.balanceCents, reserve.targetCents)}`,
    );
  } else {
    parts.push(`Muralhas ${reserve.builtPct}% ${amountOf(reserve.balanceCents, reserve.targetCents)}`);
  }
  parts.push(...view.goals.map(towerText));
  parts.push(`cofre ${money(view.vaultCents)}`);
  const decorations =
    view.decorations.length > 0 ? ` Decorações: ${view.decorations.join(", ")}.` : "";
  return `${parts.join(", ")}.${decorations}`;
}
