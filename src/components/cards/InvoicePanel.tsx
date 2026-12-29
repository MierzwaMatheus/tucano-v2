import { useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { CheckCircle2, Circle, Undo2 } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { formatBRL } from "../../lib/currency";
import { formatMonthYear } from "../../lib/dates";
import { formatEnvelopeDate } from "../../lib/envelopes";
import {
  CardSummary,
  InvoiceDetail,
  invoiceErrorMessage,
} from "../../lib/invoices";
import { ConfirmDialog } from "../ConfirmDialog";
import { ResponsiveModal } from "../FloatingActionButton";
import { MonthNavigator } from "../MonthNavigator";
import { InvoiceStatusBadge } from "./InvoiceStatusBadge";
import { PaymentForm } from "./PaymentForm";

interface Props {
  card: CardSummary;
}

type InvoiceItem = InvoiceDetail["items"][number];
type InvoicePayment = InvoiceDetail["payments"][number];

export function InvoicePanel({ card }: Props): JSX.Element {
  const [period, setPeriod] = useState({
    month: card.focus.month,
    year: card.focus.year,
  });
  const [isPaying, setIsPaying] = useState(false);
  const invoice = useQuery(api.invoices.detail, {
    cardId: card._id,
    ...period,
  });
  const payable = useQuery(api.invoices.listPayable, { cardId: card._id });
  const otherPayable = (payable ?? []).filter(
    (p) => p.month !== period.month || p.year !== period.year,
  );

  return (
    <section aria-label={`Fatura de ${card.name}`}>
      <div className="flex justify-center mb-3">
        <MonthNavigator
          month={period.month}
          year={period.year}
          onChange={(month, year) => setPeriod({ month, year })}
        />
      </div>

      {otherPayable.length > 0 && (
        <div className="mb-3">
          <p className="text-xs text-text-muted mb-1.5">
            Outras faturas a pagar
          </p>
          <div className="flex flex-wrap gap-2">
            {otherPayable.map((p) => (
              <button
                key={`${p.year}-${p.month}`}
                type="button"
                onClick={() => setPeriod({ month: p.month, year: p.year })}
                className="text-xs px-3 py-2 rounded-button border border-border text-text-secondary hover:bg-surface-elevated transition-colors"
              >
                {formatMonthYear(p.month, p.year)} ·{" "}
                {formatBRL(p.remainingCents)}
              </button>
            ))}
          </div>
        </div>
      )}

      {!invoice ? (
        <div
          role="status"
          aria-label="Carregando fatura"
          className="animate-pulse space-y-3"
        >
          <div className="h-32 bg-surface-elevated rounded-card" />
          <div className="h-14 bg-surface-elevated rounded-card" />
        </div>
      ) : (
        <>
          <InvoiceTotals invoice={invoice} onPay={() => setIsPaying(true)} />
          <InvoicePayments payments={invoice.payments} />
          <InvoiceItems items={invoice.items} />
        </>
      )}

      {isPaying && invoice && (
        <ResponsiveModal
          title={`Pagar fatura de ${formatMonthYear(invoice.month, invoice.year)}`}
          isOpen
          onClose={() => setIsPaying(false)}
        >
          <PaymentForm
            invoice={invoice}
            onPaid={() => setIsPaying(false)}
          />
        </ResponsiveModal>
      )}
    </section>
  );
}

interface TotalsProps {
  invoice: InvoiceDetail;
  onPay: () => void;
}

function InvoiceTotals({ invoice, onPay }: TotalsProps): JSX.Element {
  const isEmpty = invoice.itemCount === 0;
  return (
    <div className="bg-surface-card rounded-card border border-border-subtle shadow-card p-4 mb-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs text-text-muted">Falta pagar</p>
          <p className="text-3xl font-bold text-text-primary">
            {formatBRL(invoice.remainingCents)}
          </p>
        </div>
        {!isEmpty && (
          <InvoiceStatusBadge
            status={invoice.status}
            isOverdue={invoice.isOverdue}
          />
        )}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 mt-4 text-sm">
        <Row label="Total" value={formatBRL(invoice.totalCents)} />
        <Row label="Pago" value={formatBRL(invoice.paidCents)} />
        <Row
          label="Fechamento"
          value={formatEnvelopeDate(invoice.closingDate)}
        />
        <Row label="Vencimento" value={formatEnvelopeDate(invoice.dueDate)} />
      </dl>
      {invoice.remainingCents > 0 && (
        <button
          type="button"
          onClick={onPay}
          className="w-full mt-4 py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors"
        >
          Pagar fatura
        </button>
      )}
      {invoice.isCoveredByRefund && <SettleWithRefund invoice={invoice} />}
    </div>
  );
}

function SettleWithRefund({
  invoice,
}: {
  invoice: InvoiceDetail;
}): JSX.Element {
  const pay = useMutation(api.creditCards.payFatura);
  const [error, setError] = useState<string | null>(null);

  async function settle(): Promise<void> {
    setError(null);
    try {
      await pay({
        cardId: invoice.card._id,
        month: invoice.month,
        year: invoice.year,
      });
    } catch (e) {
      setError(invoiceErrorMessage(e));
    }
  }

  return (
    <div className="mt-4">
      <p className="text-sm text-text-secondary mb-2">
        Não falta pagar nada, mas ainda há lançamentos pendentes.
      </p>
      <button
        type="button"
        onClick={() => void settle()}
        className="w-full py-3 border border-border text-text-primary rounded-button font-semibold hover:bg-surface-elevated transition-colors"
      >
        Marcar tudo como pago
      </button>
      {error && (
        <p role="alert" className="text-sm text-status-error mt-2">
          {error}
        </p>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div>
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd className="text-text-primary">{value}</dd>
    </div>
  );
}

function InvoicePayments({
  payments,
}: {
  payments: InvoicePayment[];
}): JSX.Element | null {
  const undo = useMutation(api.invoices.undoPayment);
  const [target, setTarget] = useState<InvoicePayment | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function confirmUndo(payment: InvoicePayment): Promise<void> {
    setTarget(null);
    setError(null);
    try {
      await undo({ paymentId: payment._id });
    } catch (e) {
      setError(invoiceErrorMessage(e));
    }
  }

  if (payments.length === 0 && !error) return null;
  return (
    <div className="bg-surface-card rounded-card border border-border-subtle shadow-card p-4 mb-3">
      <h3 className="text-sm font-medium text-text-secondary mb-2">
        Pagamentos feitos
      </h3>
      <ul className="space-y-1">
        {payments.map((payment) => (
          <li
            key={payment._id}
            className="flex items-center justify-between gap-3 min-h-10 text-sm"
          >
            <span className="text-text-primary">
              {formatBRL(payment.amountCents)}
              <span className="text-text-muted">
                {" "}
                em {formatEnvelopeDate(payment.paidAt)}
              </span>
            </span>
            {payment.canUndo && (
              <button
                type="button"
                onClick={() => setTarget(payment)}
                className="flex items-center gap-1.5 px-2 py-2 rounded-button text-text-secondary hover:text-text-primary hover:bg-surface-elevated transition-colors"
              >
                <Undo2 size={14} aria-hidden="true" />
                Desfazer
              </button>
            )}
          </li>
        ))}
      </ul>
      {payments.some((payment) => !payment.canUndo) && (
        <p className="text-xs text-text-muted mt-2">
          Para desfazer um pagamento antigo, desfaça antes o que quitou a
          fatura.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-status-error mt-2">
          {error}
        </p>
      )}
      {target && (
        <ConfirmDialog
          title="Desfazer pagamento?"
          message={`O pagamento de ${formatBRL(target.amountCents)} sai da fatura, e o que ele quitou volta a ficar pendente.`}
          confirmLabel="Desfazer"
          danger
          onConfirm={() => void confirmUndo(target)}
          onCancel={() => setTarget(null)}
        />
      )}
    </div>
  );
}

function InvoiceItems({ items }: { items: InvoiceItem[] }): JSX.Element {
  if (items.length === 0)
    return (
      <p className="text-center py-10 text-text-muted text-sm">
        Nenhum lançamento nesta fatura
      </p>
    );
  return (
    <ul className="space-y-2">
      {items.map((item) => {
        const isPaid = item.status === "paid";
        const isRefund = item.type === "income";
        return (
          <li
            key={item._id}
            className="bg-surface-card rounded-card border border-border-subtle shadow-card flex items-center gap-3 px-4 py-3"
          >
            {isPaid ? (
              <CheckCircle2
                size={18}
                aria-label="Pago"
                className="flex-shrink-0 text-accent"
              />
            ) : (
              <Circle
                size={18}
                aria-label="Pendente"
                className="flex-shrink-0 text-text-muted"
              />
            )}
            <div className="flex-1 min-w-0">
              <p className="font-medium text-text-primary text-sm truncate">
                {item.name}
              </p>
              <p className="text-xs text-text-muted">
                {[
                  formatEnvelopeDate(item.date),
                  item.totalInstallments && item.totalInstallments > 1
                    ? `Parcela ${item.installmentNumber ?? 1} de ${item.totalInstallments}`
                    : null,
                  isRefund ? "Estorno" : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <span className="flex-shrink-0 font-semibold text-sm text-text-primary">
              {formatBRL(isRefund ? -item.amountCents : item.amountCents)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
