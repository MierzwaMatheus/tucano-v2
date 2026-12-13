import { waitTierFor } from "../../../../convex/lib/patrimonio";

export { formatBRL, parseBRL } from "../../../lib/currency";

const HOUR_MS = 60 * 60 * 1000;

export function waitLabel(hours: number): string {
  return hours % 24 === 0 ? `${hours / 24} ${hours === 24 ? "dia" : "dias"}` : `${hours} horas`;
}

export function waitForAmount(amountCents: number): string | null {
  if (!(amountCents > 0)) return null;
  return waitLabel(waitTierFor(amountCents).hours);
}

export function remainingLabel(releaseAt: number | null, nowMs: number): string {
  if (releaseAt === null) return "";
  const ms = releaseAt - nowMs;
  if (ms <= 0) return "Libera em instantes";
  const hours = Math.ceil(ms / HOUR_MS);
  return hours >= 48 ? `Libera em ${Math.ceil(hours / 24)} dias` : `Libera em ${hours} h`;
}

export function errorMessage(error: unknown): string {
  if (error && typeof error === "object" && "data" in error && typeof error.data === "string") {
    return error.data;
  }
  const message = error instanceof Error ? error.message : "";
  const match = /Uncaught Error: (.+?)(?: at |\n|$)/.exec(message);
  return match ? match[1] : "Não deu certo. Tente de novo.";
}

export const POT_STATUS_LABEL = {
  active: "Ativa",
  queued: "Na fila",
  completed: "Concluída",
  archived: "Arquivada",
} as const;

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export function monthLabel(month: number): string {
  return MONTHS[month - 1] ?? "";
}

export function centsToInput(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function signedBRL(cents: number): string {
  const text = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    Math.abs(cents) / 100,
  );
  return `${cents >= 0 ? "+" : "-"}${text}`;
}

export const INVESTMENT_KIND_LABEL = {
  checking: "Conta corrente",
  savings: "Poupança",
  fixed_income: "Renda fixa",
  variable_income: "Renda variável",
  crypto: "Cripto",
  other: "Outro",
} as const;
