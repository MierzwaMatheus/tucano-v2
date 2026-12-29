import { Doc } from "../_generated/dataModel";

export interface MonthTotals {
  totalIncome: number;
  totalExpense: number;
  received: number;
  paid: number;
  toReceive: number;
  pending: number;
  balance: number;
  forecast: number;
}

type Entry = Pick<
  Doc<"transactions">,
  "type" | "status" | "amountCents" | "includeInStats"
>;

export function monthTotals(entries: Entry[]): MonthTotals {
  const sum = (type: Entry["type"], status: Entry["status"]) =>
    entries
      .filter((t) => t.includeInStats && t.type === type && t.status === status)
      .reduce((total, t) => total + t.amountCents, 0);
  const received = sum("income", "paid");
  const toReceive = sum("income", "pending");
  const paid = sum("expense", "paid");
  const pending = sum("expense", "pending");
  return {
    totalIncome: received + toReceive,
    totalExpense: paid + pending,
    received,
    paid,
    toReceive,
    pending,
    balance: received - paid,
    forecast: received + toReceive - paid - pending,
  };
}

export function withPartialPayments(
  totals: MonthTotals,
  partialCents: number,
): MonthTotals {
  return {
    ...totals,
    paid: totals.paid + partialCents,
    pending: totals.pending - partialCents,
    balance: totals.balance - partialCents,
  };
}
