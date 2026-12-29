import type { Doc, Id } from "../_generated/dataModel";
import type { Period } from "./mcpHelpers";
import {
  addMonths,
  competenceFor,
  dateInPeriod,
  invoiceDueDate,
  periodIndex,
} from "./period";

export const MONTHS_AHEAD = 12;
export const SKIPPED_MONTH = "skippedMonth";

const LONG_MONTH: Period = { month: 1, year: 2024 };

export type CardDays = Pick<Doc<"creditCards">, "closingDay" | "paymentDay">;
export type RuleChange = Pick<
  Doc<"recurringRuleChanges">,
  "field" | "before" | "after" | "fromMonth" | "fromYear"
>;

export type RuleSettings = Pick<
  Doc<"recurringRules">,
  | "name"
  | "description"
  | "amountCents"
  | "categoryId"
  | "contactId"
  | "creditCardId"
  | "isSubscription"
  | "includeInStats"
  | "dueDay"
>;

export type RuleField = keyof RuleSettings;

export interface Timeline {
  rule: Doc<"recurringRules">;
  changes: RuleChange[];
  cards: Map<string, CardDays>;
}

export interface PlannedOccurrence {
  settings: RuleSettings;
  date: number;
  dueDate: number;
}

export function startOf(rule: Doc<"recurringRules">): Period {
  return { month: rule.startMonth, year: rule.startYear };
}

export function endOf(rule: Doc<"recurringRules">): Period | null {
  return rule.endMonth !== undefined && rule.endYear !== undefined
    ? { month: rule.endMonth, year: rule.endYear }
    : null;
}

export function competenceOf(
  tx: Pick<Doc<"transactions">, "competenceMonth" | "competenceYear">,
): Period {
  return { month: tx.competenceMonth, year: tx.competenceYear };
}

export function laterOf(a: Period, b: Period): Period {
  return periodIndex(a) >= periodIndex(b) ? a : b;
}

export function lastPlannedMonth(
  rule: Doc<"recurringRules">,
  current: Period,
): Period {
  const horizon = laterOf(
    addMonths(current, MONTHS_AHEAD - 1),
    startOf(rule),
  );
  const end = endOf(rule);
  return end && periodIndex(end) < periodIndex(horizon) ? end : horizon;
}

export function encodeField(
  value: string | number | boolean | undefined,
): string | undefined {
  return value === undefined ? undefined : String(value);
}

function valueAt(
  changes: RuleChange[],
  field: RuleField,
  latest: string | undefined,
  period: Period,
): string | undefined {
  const own = changes.filter((c) => c.field === field);
  if (own.length === 0) return latest;
  const applied = own.filter(
    (c) =>
      periodIndex({ month: c.fromMonth, year: c.fromYear }) <=
      periodIndex(period),
  );
  return applied.length > 0
    ? applied[applied.length - 1].after
    : own[0].before;
}

export function isPausedAt(changes: RuleChange[], period: Period): boolean {
  const applied = changes.filter(
    (c) =>
      c.field === "status" &&
      periodIndex({ month: c.fromMonth, year: c.fromYear }) <=
        periodIndex(period),
  );
  return (
    applied.length > 0 && applied[applied.length - 1].after !== "active"
  );
}

export function settingsAt(
  rule: RuleSettings,
  changes: RuleChange[],
  period: Period,
): RuleSettings {
  const read = (field: RuleField) =>
    valueAt(changes, field, encodeField(rule[field]), period);
  return {
    name: read("name") ?? rule.name,
    description: read("description"),
    amountCents: Number(read("amountCents") ?? rule.amountCents),
    categoryId: read("categoryId") as Id<"categories"> | undefined,
    contactId: read("contactId") as Id<"contacts"> | undefined,
    creditCardId: read("creditCardId") as Id<"creditCards"> | undefined,
    isSubscription: read("isSubscription") === "true",
    includeInStats: read("includeInStats") === "true",
    dueDay: Number(read("dueDay") ?? rule.dueDay),
  };
}

export function invoiceOffset(dueDay: number, card?: CardDays): number {
  if (!card) return 0;
  return (
    periodIndex(
      competenceFor(dateInPeriod(LONG_MONTH, dueDay), card.closingDay),
    ) - periodIndex(LONG_MONTH)
  );
}

function cardOf(
  timeline: Timeline,
  settings: RuleSettings,
): CardDays | undefined {
  return settings.creditCardId
    ? timeline.cards.get(settings.creditCardId)
    : undefined;
}

function chargeMonth(timeline: Timeline, period: Period, at = period): Period {
  const settings = settingsAt(timeline.rule, timeline.changes, at);
  return addMonths(
    period,
    -invoiceOffset(settings.dueDay, cardOf(timeline, settings)),
  );
}

function repeatsCharge(timeline: Timeline, period: Period): boolean {
  const start = startOf(timeline.rule);
  const charge = periodIndex(chargeMonth(timeline, period));
  const first = periodIndex(chargeMonth(timeline, start, addMonths(start, -1)));
  if (charge < first) return true;
  if (periodIndex(period) <= periodIndex(start)) return false;
  return charge <= periodIndex(chargeMonth(timeline, addMonths(period, -1)));
}

export function planOccurrence(
  timeline: Timeline,
  period: Period,
): PlannedOccurrence | null {
  if (repeatsCharge(timeline, period)) return null;
  const settings = settingsAt(timeline.rule, timeline.changes, period);
  const card = cardOf(timeline, settings);
  const date = dateInPeriod(chargeMonth(timeline, period), settings.dueDay);
  return {
    settings,
    date,
    dueDate: card
      ? invoiceDueDate(period, card.closingDay, card.paymentDay)
      : date,
  };
}
