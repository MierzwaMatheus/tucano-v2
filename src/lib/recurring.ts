import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";
import { formatBRL } from "./currency";
import { formatMonthYear, nextMonth } from "./dates";

const TIME_ZONE = "America/Sao_Paulo";
const MONTHS_AHEAD = 12;

export type RecurringList = NonNullable<
  FunctionReturnType<typeof api.recurring.list>
>;
export type RecurringRule = RecurringList["rules"][number];
export type RecurringDetail = NonNullable<
  FunctionReturnType<typeof api.recurring.get>
>;
export type RecurringChange = RecurringDetail["changes"][number];

export interface MonthYear {
  month: number;
  year: number;
}

export const SITUATION_LABELS: Record<RecurringRule["situation"], string> = {
  active: "Ativa",
  paused: "Pausada",
  cancelled: "Cancelada",
  ended: "Encerrada",
};

const FIELD_LABELS: Record<string, string> = {
  name: "Nome",
  description: "Descrição",
  amountCents: "Valor",
  categoryId: "Categoria",
  contactId: "Contato",
  creditCardId: "Cartão",
  isSubscription: "Assinatura",
  includeInStats: "Incluir no resumo",
  dueDay: "Dia da cobrança",
  end: "Último mês",
  status: "Situação",
  skippedMonth: "Mês apagado",
};

export function todayInput(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function dateFromInput(value: string): number {
  return new Date(`${value}T12:00:00-03:00`).getTime();
}

export function formatDueDate(ms: number): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(ms));
}

export function toMonthInput({ month, year }: MonthYear): string {
  return `${year}-${month.toString().padStart(2, "0")}`;
}

export function fromMonthInput(value: string): MonthYear {
  const [year, month] = value.split("-").map(Number);
  return { month, year };
}

export function monthName({ month, year }: MonthYear): string {
  return formatMonthYear(month, year).toLowerCase().replace(" ", " de ");
}

export function currentMonth(): MonthYear {
  return fromMonthInput(todayInput().slice(0, 7));
}

export function monthOptions(start: MonthYear): MonthYear[] {
  let month = currentMonth();
  const last = month.year * 12 + month.month + MONTHS_AHEAD - 1;
  if (start.year * 12 + start.month > month.year * 12 + month.month)
    month = { ...start };
  const options = [month];
  while (month.year * 12 + month.month < last) {
    month = nextMonth(month.month, month.year);
    options.push(month);
  }
  return options;
}

function changeValue(field: string, value: string | null): string {
  if (value === null) return field === "end" ? "sem fim" : "nenhum";
  if (field === "amountCents") return formatBRL(Number(value));
  if (field === "isSubscription" || field === "includeInStats")
    return value === "true" ? "sim" : "não";
  if (field === "status" && value in SITUATION_LABELS)
    return SITUATION_LABELS[
      value as RecurringRule["situation"]
    ].toLowerCase();
  if (field === "end") return monthName(fromMonthInput(value));
  return value;
}

export function describeChange(change: RecurringChange): {
  title: string;
  detail: string;
} {
  const title = FIELD_LABELS[change.field] ?? change.field;
  if (change.field === "skippedMonth")
    return { title, detail: monthName(change.from) };
  const from = changeValue(change.field, change.before);
  const to = changeValue(change.field, change.after);
  return {
    title,
    detail: `${from} → ${to}, a partir de ${monthName(change.from)}`,
  };
}

export function recurringErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) return String(error.data);
  return "Não deu certo. Tente de novo.";
}
