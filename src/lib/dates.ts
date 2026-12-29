import { formatDate, parseDate, todayIso } from "../../convex/lib/mcpHelpers";

export const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

export function formatMonthYear(month: number, year: number): string {
  return `${MONTHS[month - 1]} ${year}`;
}

export function prevMonth(month: number, year: number) {
  if (month === 1) return { month: 12, year: year - 1 };
  return { month: month - 1, year };
}

export function nextMonth(month: number, year: number) {
  if (month === 12) return { month: 1, year: year + 1 };
  return { month: month + 1, year };
}

export const todayInput = (now = Date.now()): string => todayIso(now);
export const toDateInput = (ms: number): string => formatDate(ms);
export const fromDateInput = (value: string): number => parseDate(value).ms;
