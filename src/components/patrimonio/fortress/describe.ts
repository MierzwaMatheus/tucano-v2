import type { FortressView } from "../../../../convex/patrimonio/types";
import { formatMoney } from "../ui/money";

type Goal = FortressView["goals"][number];

function towerPhrase(goal: Goal): string {
  if (goal.status === "completed") return `torre ${goal.name} concluída`;
  if (goal.status === "active" && goal.builtPct > 0) {
    const drained = goal.currentPct < goal.builtPct ? `, cofre dela em ${goal.currentPct}%` : "";
    return `torre ${goal.name} em obra até ${goal.builtPct}%${drained}`;
  }
  return `torre ${goal.name} em planta`;
}

export function fortressAriaLabel(view: FortressView): string {
  const { reserve } = view;
  if (reserve.potId === null && view.goals.length === 0) {
    return "Planta da fortaleza ainda vazia: crie a reserva para lançar a pedra fundamental.";
  }
  const parts: string[] = [];
  if (reserve.potId === null) parts.push("muralhas em planta, sem reserva de emergência");
  else {
    parts.push(`muralhas construídas até ${reserve.builtPct}% da reserva`);
    if (reserve.currentPct < reserve.builtPct) {
      parts.push(`cofre da reserva em ${reserve.currentPct}%`);
    }
  }
  parts.push(...view.goals.map(towerPhrase));
  parts.push(`cofre com ${formatMoney(view.vaultCents)}`);
  const decorations =
    view.decorations.length > 0 ? ` Decorações: ${view.decorations.join(", ")}.` : "";
  return `Planta da fortaleza: ${parts.join("; ")}.${decorations}`;
}
