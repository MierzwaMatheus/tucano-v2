import { ReactElement, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Doc, Id } from "../../convex/_generated/dataModel";
import { formatBRL } from "../lib/currency";
import { formatMonthYear, fromDateInput, todayInput } from "../lib/dates";
import { errorMessage } from "../lib/errors";
import {
  CATEGORY_SELECT,
  FORM_LABELS,
  SHOPPING_LABELS,
} from "../lib/ui-strings";
import { CategorySelect } from "./CategorySelect";

interface Props {
  list: Pick<Doc<"shoppingLists">, "_id" | "month" | "year" | "totalCents">;
  onDone: () => void;
}

export function CompleteListForm({ list, onDone }: Props): ReactElement {
  const categories = useQuery(api.categories.list, {}) ?? [];
  const creditCards = useQuery(api.creditCards.list) ?? [];
  const completeList = useMutation(api.shoppingLists.complete);
  const [date, setDate] = useState(() => todayInput());
  const [categoryId, setCategoryId] = useState<Id<"categories">>();
  const [creditCardId, setCreditCardId] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  async function handleSubmit() {
    setIsSaving(true);
    try {
      await completeList({
        id: list._id,
        completedAt: fromDateInput(date),
        categoryId,
        creditCardId: (creditCardId || undefined) as
          Id<"creditCards"> | undefined,
      });
      onDone();
    } catch (caught) {
      setError(errorMessage(caught));
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-secondary">
        {`Lança uma despesa de ${formatBRL(list.totalCents)}. `}
        {creditCardId
          ? "Ela entra pendente, na fatura da data da compra."
          : `Ela entra paga, em ${formatMonthYear(list.month, list.year)}.`}
      </p>
      <div>
        <label
          htmlFor="complete-date"
          className="block text-sm font-medium text-text-secondary mb-1"
        >
          {SHOPPING_LABELS.PURCHASE_DATE}
        </label>
        <input
          id="complete-date"
          type="date"
          className="w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary focus:border-accent outline-none"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>
      <CategorySelect
        categories={categories.filter(
          (c) => c.type === "expense" || c.type === "all",
        )}
        value={categoryId}
        onChange={setCategoryId}
        placeholder={CATEGORY_SELECT.NO_CATEGORY}
        label={FORM_LABELS.CATEGORY_OPTIONAL}
      />
      <div>
        <label
          htmlFor="complete-card"
          className="block text-sm font-medium text-text-secondary mb-1"
        >
          {SHOPPING_LABELS.PAYMENT}
        </label>
        <select
          id="complete-card"
          className="w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary focus:border-accent outline-none"
          value={creditCardId}
          onChange={(e) => setCreditCardId(e.target.value)}
        >
          <option value="">{SHOPPING_LABELS.CASH}</option>
          {creditCards.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="text-sm text-status-error">
          {error}
        </p>
      )}
      <button
        type="button"
        onClick={handleSubmit}
        disabled={!date || isSaving}
        className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
      >
        {SHOPPING_LABELS.COMPLETE_LIST}
      </button>
    </div>
  );
}
