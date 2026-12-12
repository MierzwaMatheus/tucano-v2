import { useState, type JSX } from "react";
import type { InvestmentKind, NetWorthView } from "../../../../convex/patrimonio/types";
import { INPUT_CLASS, MoneyField, centsOf } from "./MoneyField";
import { INVESTMENT_KIND_LABEL, centsToInput } from "./format";

type Investment = NetWorthView["investments"][number];
type Loan = NetWorthView["loans"][number];

export interface InvestmentDraft {
  name: string;
  kind: InvestmentKind;
  institution: string;
  balanceCents: number;
}

export interface LoanDraft {
  name: string;
  lender: string;
  balanceCents: number;
  monthlyPaymentCents?: number;
  remainingInstallments?: number;
}

interface FormProps<T, D> {
  initial?: T;
  onSubmit: (draft: D) => Promise<boolean>;
  onCancel: () => void;
}

function Actions({ busy, disabled, onCancel }: { busy: boolean; disabled: boolean; onCancel: () => void }): JSX.Element {
  return (
    <div className="flex gap-2">
      <button
        type="submit"
        disabled={busy || disabled}
        className="px-4 py-2 rounded-button bg-accent text-surface-page font-semibold text-sm disabled:opacity-40"
      >
        Salvar
      </button>
      <button type="button" onClick={onCancel} className="px-4 py-2 rounded-button text-text-secondary text-sm">
        Cancelar
      </button>
    </div>
  );
}

export function InvestmentForm({ initial, onSubmit, onCancel }: FormProps<Investment, InvestmentDraft>): JSX.Element {
  const [name, setName] = useState(initial?.name ?? "");
  const [kind, setKind] = useState<InvestmentKind>(initial?.kind ?? "fixed_income");
  const [institution, setInstitution] = useState(initial?.institution ?? "");
  const [balance, setBalance] = useState(initial ? centsToInput(initial.balanceCents) : "");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3 rounded-card border border-border-subtle p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSubmit({ name: name.trim(), kind, institution: institution.trim(), balanceCents: centsOf(balance) });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">Nome</span>
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome" className={INPUT_CLASS} />
      </label>
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">Tipo</span>
        <select value={kind} onChange={(e) => setKind(e.target.value as InvestmentKind)} aria-label="Tipo" className={INPUT_CLASS}>
          {(Object.keys(INVESTMENT_KIND_LABEL) as InvestmentKind[]).map((k) => (
            <option key={k} value={k}>
              {INVESTMENT_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">Instituição (opcional)</span>
        <input value={institution} onChange={(e) => setInstitution(e.target.value)} aria-label="Instituição" className={INPUT_CLASS} />
      </label>
      <MoneyField label="Saldo (R$)" value={balance} onChange={setBalance} />
      <Actions busy={busy} disabled={name.trim() === ""} onCancel={onCancel} />
    </form>
  );
}

export function LoanForm({ initial, onSubmit, onCancel }: FormProps<Loan, LoanDraft>): JSX.Element {
  const [name, setName] = useState(initial?.name ?? "");
  const [lender, setLender] = useState(initial?.lender ?? "");
  const [balance, setBalance] = useState(initial ? centsToInput(initial.balanceCents) : "");
  const [payment, setPayment] = useState(
    initial?.monthlyPaymentCents != null ? centsToInput(initial.monthlyPaymentCents) : "",
  );
  const [installments, setInstallments] = useState(initial?.remainingInstallments?.toString() ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3 rounded-card border border-border-subtle p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await onSubmit({
            name: name.trim(),
            lender: lender.trim(),
            balanceCents: centsOf(balance),
            monthlyPaymentCents: payment ? centsOf(payment) : undefined,
            remainingInstallments: installments ? Number(installments) : undefined,
          });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">Nome</span>
        <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nome" className={INPUT_CLASS} />
      </label>
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">Credor (opcional)</span>
        <input value={lender} onChange={(e) => setLender(e.target.value)} aria-label="Credor" className={INPUT_CLASS} />
      </label>
      <MoneyField label="Saldo devedor (R$)" value={balance} onChange={setBalance} />
      <MoneyField label="Parcela mensal (R$, opcional)" value={payment} onChange={setPayment} />
      <label className="block">
        <span className="block text-xs text-text-secondary mb-1">Parcelas restantes (opcional)</span>
        <input
          value={installments}
          onChange={(e) => setInstallments(e.target.value.replace(/\D/g, ""))}
          inputMode="numeric"
          aria-label="Parcelas restantes"
          className={INPUT_CLASS}
        />
      </label>
      <Actions busy={busy} disabled={name.trim() === ""} onCancel={onCancel} />
    </form>
  );
}
