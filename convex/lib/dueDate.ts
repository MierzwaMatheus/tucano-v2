import type { Doc } from "../_generated/dataModel";
import { partsInSaoPaulo } from "./mcpHelpers";
import { dateInPeriod, invoiceDueDate } from "./period";

const DAY_MS = 24 * 60 * 60 * 1000;

type DueFields = Pick<
  Doc<"transactions">,
  | "dueDate"
  | "date"
  | "competenceMonth"
  | "competenceYear"
  | "isRecurring"
  | "installmentGroupId"
>;
type CardDays = Pick<Doc<"creditCards">, "closingDay" | "paymentDay">;

export function effectiveDueDate(
  tx: DueFields,
  card: CardDays | null = null,
): number {
  if (tx.dueDate !== undefined) return tx.dueDate;
  const competence = { month: tx.competenceMonth, year: tx.competenceYear };
  if (card)
    return invoiceDueDate(competence, card.closingDay, card.paymentDay);
  if (tx.isRecurring || tx.installmentGroupId !== undefined)
    return dateInPeriod(competence, partsInSaoPaulo(tx.date).day);
  return tx.date;
}

function dayNumber(ms: number): number {
  const { year, month, day } = partsInSaoPaulo(ms);
  return Date.UTC(year, month - 1, day) / DAY_MS;
}

export function daysUntil(dueDate: number, now: number): number {
  return dayNumber(dueDate) - dayNumber(now);
}
