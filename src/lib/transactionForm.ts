import { Doc, Id } from "../../convex/_generated/dataModel";
import { toCents, fromCents } from "./currency";
import { fromDateInput, toDateInput, todayInput } from "./dates";

export interface TransactionFormState {
  type: "income" | "expense";
  name: string;
  amount: string;
  date: string;
  dueDate: string;
  categoryId: string;
  status: "pending" | "paid";
  isCredit: boolean;
  creditCardId: string;
  contactId: string;
  envelopeId: string;
  isRecurring: boolean;
  isSubscription: boolean;
  installments: string;
  includeInStats: boolean;
  description: string;
}

export type EditableTransaction = Pick<
  Doc<"transactions">,
  | "_id"
  | "type"
  | "name"
  | "amountCents"
  | "description"
  | "date"
  | "dueDate"
  | "categoryId"
  | "contactId"
  | "status"
  | "includeInStats"
  | "isCredit"
  | "creditCardId"
  | "installmentGroupId"
  | "recurringGroupId"
  | "recurringRuleId"
>;

export function emptyForm(now = Date.now()): TransactionFormState {
  return {
    type: "expense",
    name: "",
    amount: "",
    date: todayInput(now),
    dueDate: "",
    categoryId: "",
    status: "pending",
    isCredit: false,
    creditCardId: "",
    contactId: "",
    envelopeId: "",
    isRecurring: false,
    isSubscription: false,
    installments: "1",
    includeInStats: true,
    description: "",
  };
}

export function formFromTransaction(
  tx: EditableTransaction,
): TransactionFormState {
  return {
    ...emptyForm(),
    type: tx.type,
    name: tx.name,
    amount: fromCents(tx.amountCents).toString(),
    date: toDateInput(tx.date),
    dueDate: tx.dueDate === undefined ? "" : toDateInput(tx.dueDate),
    categoryId: tx.categoryId ?? "",
    status: tx.status,
    isCredit: tx.isCredit,
    creditCardId: tx.creditCardId ?? "",
    contactId: tx.contactId ?? "",
    includeInStats: tx.includeInStats,
    description: tx.description ?? "",
  };
}

export function isInGroup(tx: EditableTransaction): boolean {
  return !!(tx.installmentGroupId ?? tx.recurringGroupId ?? tx.recurringRuleId);
}

export function canSubmit(
  form: TransactionFormState,
  isGroupMember = false,
): boolean {
  if (!form.name.trim() || !form.amount) return false;
  if (isGroupMember) return true;
  return !!form.date && (!form.isCredit || !!form.creditCardId);
}

function amountCents(form: TransactionFormState): number {
  return toCents(parseFloat(form.amount) || 0);
}

export function addPayload(form: TransactionFormState) {
  const hasDueDate = form.dueDate && !form.isCredit && !form.isRecurring;
  return {
    type: form.type,
    name: form.name.trim(),
    amountCents: amountCents(form),
    date: fromDateInput(form.date),
    dueDate: hasDueDate ? fromDateInput(form.dueDate) : undefined,
    categoryId: (form.categoryId || undefined) as Id<"categories"> | undefined,
    status: form.status,
    isCredit: form.isCredit,
    creditCardId: (form.isCredit && form.creditCardId
      ? form.creditCardId
      : undefined) as Id<"creditCards"> | undefined,
    isRecurring: form.isRecurring,
    isSubscription: form.isSubscription,
    installments: parseInt(form.installments) || 1,
    includeInStats: form.includeInStats,
    description: form.description || undefined,
    contactId: (form.contactId || undefined) as Id<"contacts"> | undefined,
    envelopeId: (form.envelopeId && !form.isRecurring
      ? form.envelopeId
      : undefined) as Id<"envelopes"> | undefined,
  };
}

export function editPayload(
  form: TransactionFormState,
  tx: EditableTransaction,
) {
  return {
    id: tx._id,
    name: form.name.trim(),
    amountCents: amountCents(form),
    description: form.description,
    categoryId: (form.categoryId || null) as Id<"categories"> | null,
    status: form.status,
    includeInStats: form.includeInStats,
    contactId: (form.contactId || null) as Id<"contacts"> | null,
    ...(isInGroup(tx)
      ? {}
      : {
          date: fromDateInput(form.date),
          creditCardId: (form.isCredit
            ? form.creditCardId
            : null) as Id<"creditCards"> | null,
        }),
    ...(form.isCredit
      ? {}
      : { dueDate: form.dueDate ? fromDateInput(form.dueDate) : null }),
  };
}
