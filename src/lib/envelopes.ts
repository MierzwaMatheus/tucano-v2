import { ConvexError } from "convex/values";

const TIME_ZONE = "America/Sao_Paulo";

export const ENVELOPE_LABELS = {
  NET: "Custo seu",
  GROSS: "Bruto",
  RETURNED: "Volta",
  OPEN: "Aberto",
  CLOSED: "Fechado",
  IN_PROGRESS: "em andamento",
  NEW_ENVELOPE: "Novo envelope",
  EDIT_ENVELOPE: "Editar envelope",
  CLOSE: "Fechar",
  REOPEN: "Reabrir",
} as const;

export function formatEnvelopeDate(date: number): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(date));
}

export function toDateInput(date: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));
}

export function todayInput(): string {
  return toDateInput(Date.now());
}

export function fromDateInput(value: string): number {
  return new Date(`${value}T12:00:00-03:00`).getTime();
}

export function envelopeErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) return String(error.data);
  return "Não deu certo. Tente de novo.";
}
