import { useState, type FormEvent, type JSX } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { formatMonetaryValue } from "../../hooks/useMonetaryInput";
import { formatBRL, fromCents, parseBRL } from "../../lib/currency";
import { fromDateInput, todayInput } from "../../lib/envelopes";
import { InvoiceDetail, invoiceErrorMessage } from "../../lib/invoices";
import { INPUT_CLASS, MoneyField } from "../patrimonio/pots/MoneyField";
import type { Renewal } from "../RenewRecurringDialog";

interface Props {
  invoice: InvoiceDetail;
  onPaid: (renewals: Renewal[]) => void;
}

export function PaymentForm({ invoice, onPaid }: Props): JSX.Element {
  const pay = useMutation(api.creditCards.payFatura);
  const [amount, setAmount] = useState(
    formatMonetaryValue(String(fromCents(invoice.remainingCents))),
  );
  const [date, setDate] = useState(todayInput());
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const amountCents = parseBRL(amount);
  const isTooMuch = amountCents > invoice.remainingCents;
  const isPartial = amountCents > 0 && amountCents < invoice.remainingCents;
  const isFuture = date > todayInput();

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (amountCents <= 0 || isTooMuch || !date || isFuture) return;
    setError(null);
    setIsSaving(true);
    try {
      const result = await pay({
        cardId: invoice.card._id,
        month: invoice.month,
        year: invoice.year,
        amountCents,
        paidAt: fromDateInput(date),
      });
      onPaid(result.renewals);
    } catch (e) {
      setError(invoiceErrorMessage(e));
      setIsSaving(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      noValidate
      className="space-y-4"
    >
      <p className="text-sm text-text-secondary">
        Falta {formatBRL(invoice.remainingCents)} nesta fatura.
      </p>
      <MoneyField label="Valor pago" value={amount} onChange={setAmount} />
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">
          Data do pagamento
        </span>
        <input
          type="date"
          max={todayInput()}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className={INPUT_CLASS}
        />
      </label>
      {isTooMuch && (
        <p role="alert" className="text-sm text-status-error">
          O valor passa do que falta na fatura.
        </p>
      )}
      {isFuture && (
        <p role="alert" className="text-sm text-status-error">
          A data não pode ser futura.
        </p>
      )}
      {isPartial && (
        <p className="text-sm text-text-secondary">
          Vão faltar {formatBRL(invoice.remainingCents - amountCents)}. Os
          lançamentos continuam pendentes até a fatura ser quitada.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-status-error">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={amountCents <= 0 || isTooMuch || !date || isFuture || isSaving}
        className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
      >
        Registrar pagamento
      </button>
    </form>
  );
}
