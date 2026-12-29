import { ConvexError, v, Infer } from "convex/values";
import { Doc } from "../_generated/dataModel";

export const TIME_ZONE = "America/Sao_Paulo";
const NOON_IN_SAO_PAULO_UTC_HOUR = 15;

export interface Period {
  month: number;
  year: number;
}

export interface LocalDate {
  iso: string;
  ms: number;
}

export function partsInSaoPaulo(ms: number): {
  year: number;
  month: number;
  day: number;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ms));
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

export function todayIso(now = Date.now()): string {
  const { year, month, day } = partsInSaoPaulo(now);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function parseDate(
  text: string | undefined,
  now = Date.now(),
): LocalDate {
  const iso = text?.trim() || todayIso(now);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) throw new ConvexError(`Data inválida: "${iso}". Use AAAA-MM-DD.`);
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const ms = Date.UTC(year, month - 1, day, NOON_IN_SAO_PAULO_UTC_HOUR);
  const check = new Date(ms);
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day)
    throw new ConvexError(`Data inválida: "${iso}".`);
  return { iso, ms };
}

export function formatDate(ms: number): string {
  const { year, month, day } = partsInSaoPaulo(ms);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function parsePeriod(
  text: string | undefined,
  now = Date.now(),
): Period {
  if (!text?.trim()) {
    const { year, month } = partsInSaoPaulo(now);
    return { month, year };
  }
  const match = /^(\d{4})-(\d{1,2})$/.exec(text.trim());
  const month = match ? Number(match[2]) : 0;
  if (!match || month < 1 || month > 12)
    throw new ConvexError(`Mês inválido: "${text}". Use AAAA-MM.`);
  return { month, year: Number(match[1]) };
}

export function formatPeriod(month: number, year: number): string {
  return `${year}-${pad(month)}`;
}

export function toCents(reais: number, label = "Valor"): number {
  if (!Number.isFinite(reais) || reais < 0)
    throw new ConvexError(`${label} inválido: ${reais}.`);
  return Math.round(reais * 100);
}

export function toReais(cents: number): number {
  return Math.round(cents) / 100;
}

export function normalizeText(text: string): string {
  return text.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

const NONE_WORDS = new Set([
  "nenhum",
  "nenhuma",
  "-",
  "sem contato",
  "sem cartao",
  "sem vencimento",
]);

export function meansNone(ref: string): boolean {
  return NONE_WORDS.has(normalizeText(ref));
}

interface Findable {
  _id: string;
}

export function pickOne<T extends Findable>(
  items: T[],
  ref: string,
  label: string,
  nameOf: (item: T) => string,
): T {
  const byId = items.find((item) => item._id === ref);
  if (byId) return byId;
  const wanted = normalizeText(ref);
  let found = items.filter((item) => normalizeText(nameOf(item)) === wanted);
  if (found.length === 0)
    found = items.filter((item) =>
      normalizeText(nameOf(item)).includes(wanted),
    );
  if (found.length === 1) return found[0];
  const options = (found.length ? found : items)
    .slice(0, 30)
    .map((item) => `${nameOf(item)} (id ${item._id})`)
    .join("; ");
  const problem = found.length ? "é ambíguo" : "não foi encontrado";
  throw new ConvexError(
    `${label} "${ref}" ${problem}. Nada foi gravado. Opções: ${options || "nenhuma cadastrada"}.`,
  );
}

export async function asToolError<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof ConvexError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new ConvexError(message);
  }
}

export const vTransactionView = v.object({
  id: v.string(),
  name: v.string(),
  type: v.union(v.literal("despesa"), v.literal("receita")),
  amount: v.number(),
  date: v.string(),
  month: v.string(),
  dueDate: v.optional(v.string()),
  status: v.union(v.literal("pago"), v.literal("pendente")),
  category: v.optional(v.string()),
  card: v.optional(v.string()),
  contact: v.optional(v.string()),
  installment: v.optional(v.string()),
  recurring: v.boolean(),
  subscription: v.boolean(),
  inStats: v.boolean(),
  description: v.optional(v.string()),
  envelope: v.optional(v.string()),
});

export type TransactionView = Infer<typeof vTransactionView>;

export interface TransactionNames {
  category?: string;
  card?: string;
  contact?: string;
  envelope?: string;
}

export function transactionView(
  tx: Doc<"transactions">,
  names: TransactionNames = {},
): TransactionView {
  const view: TransactionView = {
    id: tx._id,
    name: tx.name,
    type: tx.type === "expense" ? "despesa" : "receita",
    amount: toReais(tx.amountCents),
    date: formatDate(tx.date),
    month: formatPeriod(tx.competenceMonth, tx.competenceYear),
    status: tx.status === "paid" ? "pago" : "pendente",
    recurring: tx.isRecurring,
    subscription: tx.isSubscription ?? false,
    inStats: tx.includeInStats,
  };
  if (tx.dueDate !== undefined) view.dueDate = formatDate(tx.dueDate);
  if (names.category) view.category = names.category;
  if (names.card) view.card = names.card;
  if (names.contact) view.contact = names.contact;
  if (names.envelope) view.envelope = names.envelope;
  if (tx.totalInstallments)
    view.installment = `${tx.installmentNumber ?? 1}/${tx.totalInstallments}`;
  if (tx.description) view.description = tx.description;
  return view;
}
