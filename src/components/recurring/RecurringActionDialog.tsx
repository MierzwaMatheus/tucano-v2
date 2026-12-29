import { useState, type JSX } from "react";
import { useMutation } from "convex/react";
import { api } from "../../../convex/_generated/api";
import {
  monthName,
  monthOptions,
  recurringErrorMessage,
  type RecurringRule,
} from "../../lib/recurring";
import { ConfirmDialog } from "../ConfirmDialog";
import { MonthSelect } from "./MonthSelect";

export type RecurringAction = "pause" | "resume" | "cancel";

interface Props {
  rule: RecurringRule;
  action: RecurringAction;
  onDone: () => void;
}

const TEXTS = {
  pause: {
    title: "Pausar",
    confirm: "Pausar",
    effect: (month: string) =>
      `Os lançamentos pendentes a partir de ${month} serão apagados e nenhum novo será criado até você retomar. O que já foi pago continua.`,
  },
  resume: {
    title: "Retomar",
    confirm: "Retomar",
    effect: (month: string) =>
      `Os lançamentos voltam a ser criados todo mês a partir de ${month}.`,
  },
  cancel: {
    title: "Cancelar",
    confirm: "Cancelar de vez",
    effect: (month: string) =>
      `Os lançamentos pendentes a partir de ${month} serão apagados. O que já foi pago continua. Para voltar, será preciso cadastrar de novo.`,
  },
} as const;

export function RecurringActionDialog({ rule, action, onDone }: Props): JSX.Element {
  const mutations = {
    pause: useMutation(api.recurring.pause),
    resume: useMutation(api.recurring.resume),
    cancel: useMutation(api.recurring.cancel),
  };
  const months = monthOptions(rule.start);
  const [from, setFrom] = useState(months[0]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const texts = TEXTS[action];

  async function confirm(): Promise<void> {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      await mutations[action]({
        ruleId: rule._id,
        fromMonth: from.month,
        fromYear: from.year,
      });
      onDone();
    } catch (e) {
      setError(recurringErrorMessage(e));
      setSaving(false);
    }
  }

  return (
    <ConfirmDialog
      title={`${texts.title} ${rule.name}?`}
      message={texts.effect(monthName(from))}
      confirmLabel={saving ? "Salvando..." : texts.confirm}
      cancelLabel="Voltar"
      danger={action === "cancel"}
      onConfirm={() => void confirm()}
      onCancel={onDone}
    >
      <div className="mb-4">
        <MonthSelect
          id="recurring-action-from"
          label="A partir de qual mês?"
          value={from}
          options={months}
          onChange={setFrom}
        />
        {error && (
          <p role="alert" className="text-sm text-status-error mt-2">
            {error}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}
