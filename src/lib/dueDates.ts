import { daysUntil } from "../../convex/lib/dueDate";
import { toDateInput } from "./dates";

export interface DueLabel {
  text: string;
  isOverdue: boolean;
}

export function dueLabel(dueDate: number, now = Date.now()): DueLabel {
  const days = daysUntil(dueDate, now);
  const [, month, day] = toDateInput(dueDate).split("-");
  if (days < -1) return { text: `venceu há ${-days} dias`, isOverdue: true };
  if (days === -1) return { text: "venceu ontem", isOverdue: true };
  if (days === 0) return { text: "vence hoje", isOverdue: false };
  if (days === 1) return { text: "vence amanhã", isOverdue: false };
  return { text: `vence ${day}/${month}`, isOverdue: false };
}

export function byEffectiveDueDate(
  a: { effectiveDueDate: number },
  b: { effectiveDueDate: number },
): number {
  return a.effectiveDueDate - b.effectiveDueDate;
}
