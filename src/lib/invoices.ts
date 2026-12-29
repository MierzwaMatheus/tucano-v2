import { ConvexError } from "convex/values";
import type { FunctionReturnType } from "convex/server";
import { api } from "../../convex/_generated/api";

export type CardSummary = FunctionReturnType<
  typeof api.invoices.cardSummaries
>[number];
export type InvoiceDetail = NonNullable<
  FunctionReturnType<typeof api.invoices.detail>
>;
export type InvoiceStatus = InvoiceDetail["status"];

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  open: "Aberta",
  closed: "Fechada",
  partial: "Paga em parte",
  paid: "Paga",
};

export function pluralize(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function parseCardDay(value: string): number | null {
  const day = Number(value);
  return value.trim() !== "" && Number.isInteger(day) && day >= 1 && day <= 31
    ? day
    : null;
}

export function invoiceErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) return String(error.data);
  return "Não deu certo. Tente de novo.";
}
