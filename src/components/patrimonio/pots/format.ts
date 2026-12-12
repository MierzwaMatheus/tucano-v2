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
