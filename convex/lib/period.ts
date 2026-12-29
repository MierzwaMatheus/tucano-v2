import { partsInSaoPaulo, type Period } from "./mcpHelpers";

const NOON_IN_SAO_PAULO_UTC_HOUR = 15;

export function addMonths(period: Period, count: number): Period {
  const index = period.year * 12 + (period.month - 1) + count;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}

export function periodIndex(period: Period): number {
  return period.year * 12 + (period.month - 1);
}

export function daysInMonth({ month, year }: Period): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function dateInPeriod(period: Period, day: number): number {
  return Date.UTC(
    period.year,
    period.month - 1,
    Math.min(day, daysInMonth(period)),
    NOON_IN_SAO_PAULO_UTC_HOUR,
  );
}

export function competenceFor(purchaseMs: number, closingDay?: number): Period {
  const { year, month, day } = partsInSaoPaulo(purchaseMs);
  const period = { year, month };
  if (closingDay === undefined) return period;
  return day >= Math.min(closingDay, daysInMonth(period))
    ? addMonths(period, 1)
    : period;
}

export function invoiceDueDate(
  invoice: Period,
  closingDay: number,
  paymentDay: number,
): number {
  return dateInPeriod(
    paymentDay > closingDay ? invoice : addMonths(invoice, 1),
    paymentDay,
  );
}
