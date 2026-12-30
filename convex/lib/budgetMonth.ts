import type { Doc } from "../_generated/dataModel";
import { partsInSaoPaulo, type Period } from "./mcpHelpers";
import { addMonths } from "./period";
import { invoiceOffset, type CardDays } from "./recurrence";

type BudgetFields = Pick<
  Doc<"transactions">,
  | "date"
  | "competenceMonth"
  | "competenceYear"
  | "isRecurring"
  | "installmentNumber"
>;

export function budgetMonth(tx: BudgetFields, card: CardDays | null): Period {
  const { year, month, day } = partsInSaoPaulo(tx.date);
  if (tx.isRecurring)
    return addMonths(
      { month: tx.competenceMonth, year: tx.competenceYear },
      -invoiceOffset(day, card ?? undefined),
    );
  return addMonths({ year, month }, (tx.installmentNumber ?? 1) - 1);
}

export function isCommitted(
  tx: Pick<Doc<"transactions">, "isRecurring" | "installmentNumber">,
): boolean {
  return tx.isRecurring || (tx.installmentNumber ?? 1) > 1;
}
