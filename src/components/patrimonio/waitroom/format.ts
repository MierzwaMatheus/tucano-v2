import { ConvexError } from "convex/values";

const TIME_ZONE = "America/Sao_Paulo";
const HOUR_MS = 60 * 60 * 1000;

export const TRIGGER_LABELS = {
  tedio: "Tédio",
  estresse: "Estresse",
  anuncio: "Anúncio",
  outro: "Outro",
} as const;

export type Trigger = keyof typeof TRIGGER_LABELS;

export function formatRelease(releaseAt: number): string {
  const parts = new Intl.DateTimeFormat("pt-BR", {
    timeZone: TIME_ZONE,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(releaseAt));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const weekday = get("weekday").replace(".", "");
  const hour = String(Number(get("hour")));
  const minute = get("minute");
  return `libera ${weekday} ${hour}h${minute === "00" ? "" : minute}`;
}

export function formatRemaining(remainingMs: number): string {
  const hours = Math.ceil(remainingMs / HOUR_MS);
  if (hours <= 1) return "falta menos de 1h";
  if (hours < 48) return `faltam ${hours}h`;
  return `faltam ${Math.ceil(hours / 24)} dias`;
}

export function errorMessage(error: unknown): string {
  if (error instanceof ConvexError) return String(error.data);
  return "Não deu certo. Tente de novo.";
}
