import { useCallback, useState, type FormEvent, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { BadgeCheck } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { formatMonetaryValue, useMonetaryInput } from "../../hooks/useMonetaryInput";
import { fromCents, toCents } from "../../lib/currency";
import {
  dateFromInput,
  fromMonthInput,
  monthOptions,
  recurringErrorMessage,
  todayInput,
  toMonthInput,
  type RecurringRule,
} from "../../lib/recurring";
import { ACTIONS, CATEGORY_SELECT, FORM_LABELS, TYPE_LABELS } from "../../lib/ui-strings";
import { cn } from "../../lib/utils";
import { CategorySelect } from "../CategorySelect";
import { Toggle } from "../Toggle";
import { MonthSelect } from "./MonthSelect";

const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none";
const LABEL_CLASS = "block text-sm font-medium text-text-secondary mb-1";

interface Props {
  rule?: RecurringRule;
  onSaved: () => void;
}

export function RecurringForm({ rule, onSaved }: Props): JSX.Element {
  const create = useMutation(api.recurring.create);
  const update = useMutation(api.recurring.update);
  const categories = useQuery(api.categories.list, {}) ?? [];
  const cards = useQuery(api.creditCards.list, {}) ?? [];
  const contacts = useQuery(api.contacts.list, {}) ?? [];

  const months = monthOptions(rule?.start ?? { month: 1, year: 2000 });
  const [from, setFrom] = useState(months[0]);
  const [type, setType] = useState(rule?.type ?? "expense");
  const [name, setName] = useState(rule?.name ?? "");
  const [amount, setAmount] = useState(rule ? fromCents(rule.amountCents).toString() : "");
  const [date, setDate] = useState(todayInput);
  const [dueDay, setDueDay] = useState(rule?.dueDay.toString() ?? "");
  const [cardId, setCardId] = useState<string>(rule?.creditCardId ?? "");
  const [categoryId, setCategoryId] = useState<Id<"categories"> | undefined>(rule?.categoryId);
  const [contactId, setContactId] = useState<string>(rule?.contactId ?? "");
  const [description, setDescription] = useState(rule?.description ?? "");
  const [isSubscription, setIsSubscription] = useState(rule?.isSubscription ?? false);
  const [includeInStats, setIncludeInStats] = useState(rule?.includeInStats ?? true);
  const [end, setEnd] = useState(rule?.end ? toMonthInput(rule.end) : "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleAmount = useMonetaryInput(
    amount,
    useCallback((_formatted: string, numeric: string) => setAmount(numeric), []),
  );

  async function saveNew(): Promise<void> {
    const lastMonth = end ? fromMonthInput(end) : undefined;
    await create({
      type,
      name,
      amountCents: toCents(Number(amount)),
      date: dateFromInput(date),
      creditCardId: cardId ? (cardId as Id<"creditCards">) : undefined,
      categoryId,
      contactId: contactId ? (contactId as Id<"contacts">) : undefined,
      description: description.trim() || undefined,
      isSubscription: type === "expense" && isSubscription,
      includeInStats,
      endMonth: lastMonth?.month,
      endYear: lastMonth?.year,
    });
  }

  async function saveChanges(current: RecurringRule): Promise<void> {
    const changed = <T,>(value: T, before: T): T | undefined =>
      value === before ? undefined : value;
    const previousEnd = current.end ? toMonthInput(current.end) : "";
    await update({
      ruleId: current._id,
      fromMonth: from.month,
      fromYear: from.year,
      name: changed(name.trim(), current.name),
      amountCents: changed(toCents(Number(amount)), current.amountCents),
      dueDay: changed(Number(dueDay), current.dueDay),
      creditCardId: changed(
        cardId ? (cardId as Id<"creditCards">) : null,
        current.creditCardId ?? null,
      ),
      categoryId: changed(categoryId ?? null, current.categoryId ?? null),
      contactId: changed(
        contactId ? (contactId as Id<"contacts">) : null,
        current.contactId ?? null,
      ),
      description: changed(description.trim() || null, current.description ?? null),
      isSubscription: changed(isSubscription, current.isSubscription),
      includeInStats: changed(includeInStats, current.includeInStats),
      end: end === previousEnd ? undefined : end ? fromMonthInput(end) : null,
    });
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      if (rule) await saveChanges(rule);
      else await saveNew();
      onSaved();
    } catch (e) {
      setError(recurringErrorMessage(e));
      setSaving(false);
    }
  }

  const incomplete = !name.trim() || !Number(amount) || (rule ? !dueDay : !date);

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      {rule ? (
        <div>
          <MonthSelect
            id="recurring-from"
            label="A partir de qual mês?"
            value={from}
            options={months}
            onChange={setFrom}
          />
          <p className="text-xs text-text-muted mt-1">
            Muda os meses pendentes daí em diante. Mês pago ou editado à parte fica como está.
          </p>
        </div>
      ) : (
        <div className="flex rounded-button overflow-hidden border border-border" role="group" aria-label="Tipo">
          {(["expense", "income"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={type === option}
              onClick={() => {
                setType(option);
                setCategoryId(undefined);
                if (option === "income") setCardId("");
              }}
              className={cn(
                "flex-1 py-2.5 text-sm font-medium transition-colors",
                type === option
                  ? "bg-accent text-surface-page"
                  : "text-text-muted hover:bg-surface-elevated",
              )}
            >
              {option === "expense" ? TYPE_LABELS.EXPENSE : TYPE_LABELS.INCOME}
            </button>
          ))}
        </div>
      )}

      <div>
        <label htmlFor="recurring-name" className={LABEL_CLASS}>
          {FORM_LABELS.NAME_REQUIRED}
        </label>
        <input
          id="recurring-name"
          placeholder="Ex: Internet"
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT_CLASS}
        />
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor="recurring-amount" className={LABEL_CLASS}>
            {FORM_LABELS.VALUE_REQUIRED}
          </label>
          <input
            id="recurring-amount"
            inputMode="numeric"
            placeholder="0,00"
            value={formatMonetaryValue(amount)}
            onChange={handleAmount}
            className={INPUT_CLASS}
          />
        </div>
        {rule ? (
          <div>
            <label htmlFor="recurring-day" className={LABEL_CLASS}>
              Dia da cobrança
            </label>
            <input
              id="recurring-day"
              type="number"
              min={1}
              max={31}
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        ) : (
          <div>
            <label htmlFor="recurring-date" className={LABEL_CLASS}>
              Primeira cobrança
            </label>
            <input
              id="recurring-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        )}
      </div>

      {type === "expense" && (
        <div>
          <label htmlFor="recurring-card" className={LABEL_CLASS}>
            Cartão (opcional)
          </label>
          <select
            id="recurring-card"
            value={cardId}
            onChange={(e) => setCardId(e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">Fora do cartão</option>
            {cards.map((card) => (
              <option key={card._id} value={card._id}>
                {card.name}
              </option>
            ))}
          </select>
          {cardId && (
            <p className="text-xs text-text-muted mt-1">
              Cobrança no dia do fechamento ou depois entra na fatura do mês seguinte.
            </p>
          )}
        </div>
      )}

      <CategorySelect
        categories={categories.filter((c) => c.type === type || c.type === "all")}
        value={categoryId}
        onChange={setCategoryId}
        placeholder={CATEGORY_SELECT.NO_CATEGORY}
        label={FORM_LABELS.CATEGORY_OPTIONAL}
      />

      <div>
        <label htmlFor="recurring-contact" className={LABEL_CLASS}>
          Contato (opcional)
        </label>
        <select
          id="recurring-contact"
          value={contactId}
          onChange={(e) => setContactId(e.target.value)}
          className={INPUT_CLASS}
        >
          <option value="">Sem contato</option>
          {contacts.map((contact) => (
            <option key={contact._id} value={contact._id}>
              {contact.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="recurring-end" className={LABEL_CLASS}>
          Último mês (opcional)
        </label>
        <div className="flex gap-2">
          <input
            id="recurring-end"
            type="month"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={INPUT_CLASS}
          />
          {end && (
            <button
              type="button"
              onClick={() => setEnd("")}
              className="flex-shrink-0 px-3 rounded-button border border-border text-sm text-text-secondary hover:bg-surface-elevated transition-colors"
            >
              Sem fim
            </button>
          )}
        </div>
        <p className="text-xs text-text-muted mt-1">Em branco, segue até você cancelar.</p>
      </div>

      <div>
        <label htmlFor="recurring-description" className={LABEL_CLASS}>
          {FORM_LABELS.DESCRIPTION}
        </label>
        <textarea
          id="recurring-description"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className={cn(INPUT_CLASS, "resize-none")}
        />
      </div>

      {type === "expense" && (
        <Toggle
          checked={isSubscription}
          onChange={setIsSubscription}
          label={FORM_LABELS.IS_SUBSCRIPTION}
          icon={<BadgeCheck size={15} />}
        />
      )}
      <Toggle
        checked={includeInStats}
        onChange={setIncludeInStats}
        label={FORM_LABELS.INCLUDE_IN_STATS}
      />

      {error && (
        <p role="alert" className="text-sm text-status-error">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={saving || incomplete}
        className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
      >
        {rule ? ACTIONS.SAVE : ACTIONS.CREATE}
      </button>
    </form>
  );
}
