import { useState, type FormEvent, type JSX } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { formatMonetaryValue } from "../../hooks/useMonetaryInput";
import { fromCents, parseBRL } from "../../lib/currency";
import {
  CardSummary,
  invoiceErrorMessage,
  parseCardDay,
} from "../../lib/invoices";
import { INPUT_CLASS, MoneyField } from "../patrimonio/pots/MoneyField";

const CARD_COLORS = [
  "#2BD97F",
  "#1FA85F",
  "#14b8a6",
  "#3b82f6",
  "#8b5cf6",
  "#6366f1",
  "#ec4899",
  "#f43f5e",
  "#f97316",
  "#64748b",
];

interface Props {
  card?: CardSummary;
  onDone: () => void;
}

export function CardForm({ card, onDone }: Props): JSX.Element {
  const createCard = useMutation(api.creditCards.create);
  const updateCard = useMutation(api.creditCards.update);
  const [name, setName] = useState(card?.name ?? "");
  const [closingDay, setClosingDay] = useState(String(card?.closingDay ?? 10));
  const [paymentDay, setPaymentDay] = useState(String(card?.paymentDay ?? 20));
  const [limit, setLimit] = useState(
    card?.creditLimitCents
      ? formatMonetaryValue(String(fromCents(card.creditLimitCents)))
      : "",
  );
  const [color, setColor] = useState(card?.color ?? CARD_COLORS[0]);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const colors = CARD_COLORS.includes(color)
    ? CARD_COLORS
    : [color, ...CARD_COLORS];
  const closing = parseCardDay(closingDay);
  const payment = parseCardDay(paymentDay);
  const hasInvalidDay = closing === null || payment === null;

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!name.trim() || closing === null || payment === null) return;
    const limitCents = parseBRL(limit);
    const fields = {
      name: name.trim(),
      closingDay: closing,
      paymentDay: payment,
      color,
    };
    setError(null);
    setIsSaving(true);
    try {
      if (card)
        await updateCard({
          id: card._id,
          ...fields,
          creditLimitCents: limitCents > 0 ? limitCents : null,
        });
      else
        await createCard({
          ...fields,
          creditLimitCents: limitCents > 0 ? limitCents : undefined,
        });
      onDone();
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
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">
          Nome do cartão
        </span>
        <input
          className={INPUT_CLASS}
          placeholder="Ex.: Nubank"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <DayField
          label="Dia de fechamento"
          value={closingDay}
          isInvalid={closing === null}
          onChange={setClosingDay}
        />
        <DayField
          label="Dia de vencimento"
          value={paymentDay}
          isInvalid={payment === null}
          onChange={setPaymentDay}
        />
      </div>
      {hasInvalidDay && (
        <p role="alert" className="text-sm text-status-error">
          Os dias precisam ser de 1 a 31.
        </p>
      )}
      {card && (
        <p className="text-xs text-text-muted">
          Mudar o fechamento ou o vencimento vale só para compras novas. O que
          já foi lançado continua na mesma fatura.
        </p>
      )}
      <MoneyField
        label="Limite de crédito (opcional)"
        value={limit}
        onChange={setLimit}
      />
      <div>
        <span className="block text-xs text-text-secondary mb-2">Cor</span>
        <div
          className="flex flex-wrap gap-2"
          role="radiogroup"
          aria-label="Cor do cartão"
        >
          {colors.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={`Cor ${c}`}
              onClick={() => setColor(c)}
              style={{ background: c }}
              className={`w-8 h-8 rounded-full transition-transform ${
                color === c
                  ? "scale-110 ring-2 ring-offset-2 ring-offset-surface-card ring-text-secondary"
                  : ""
              }`}
            />
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-status-error">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={!name.trim() || hasInvalidDay || isSaving}
        className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
      >
        {card ? "Salvar" : "Criar cartão"}
      </button>
    </form>
  );
}

interface DayFieldProps {
  label: string;
  value: string;
  isInvalid: boolean;
  onChange: (value: string) => void;
}

function DayField({
  label,
  value,
  isInvalid,
  onChange,
}: DayFieldProps): JSX.Element {
  return (
    <label className="block">
      <span className="block text-xs text-text-secondary mb-1">{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={31}
        aria-invalid={isInvalid}
        className={INPUT_CLASS}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
