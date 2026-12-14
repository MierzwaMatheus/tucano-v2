import { Component, useState, type JSX, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  QrCode,
  Trash2,
  User,
  X,
} from "lucide-react";
import { api } from "../../convex/_generated/api";
import { Doc, Id } from "../../convex/_generated/dataModel";
import { formatBRL } from "../lib/currency";
import {
  ENVELOPE_LABELS,
  formatEnvelopeDate,
  toDateInput,
} from "../lib/envelopes";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PixPayModal } from "../components/PixPayModal";
import {
  RenewRecurringDialog,
  Renewal,
} from "../components/RenewRecurringDialog";
import { ResponsiveModal } from "../components/FloatingActionButton";
import { EnvelopeForm } from "../components/envelopes/EnvelopeForm";
import { AddTransactionsModal } from "../components/envelopes/AddTransactionsModal";

type EnvelopeDetail = NonNullable<FunctionReturnType<typeof api.envelopes.get>>;
type EnvelopeTx = EnvelopeDetail["transactions"][number];

export function EnvelopePage(): JSX.Element {
  const { envelopeId } = useParams();
  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto">
      <EnvelopeErrorBoundary key={envelopeId}>
        <EnvelopeView envelopeId={envelopeId as Id<"envelopes">} />
      </EnvelopeErrorBoundary>
    </div>
  );
}

interface BoundaryProps {
  children: ReactNode;
}

class EnvelopeErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="text-center py-16">
        <p className="text-text-secondary font-medium">Envelope não encontrado</p>
        <Link
          to="/finance"
          className="inline-block mt-4 text-sm text-accent hover:text-accent-hover"
        >
          Voltar para a Visão
        </Link>
      </div>
    );
  }
}

function EnvelopeView({ envelopeId }: { envelopeId: Id<"envelopes"> }): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const [removing, setRemoving] = useState(false);
  const detail = useQuery(api.envelopes.get, removing ? "skip" : { envelopeId });
  const close = useMutation(api.envelopes.close);
  const reopen = useMutation(api.envelopes.reopen);
  const remove = useMutation(api.envelopes.remove);
  const removeTransaction = useMutation(api.envelopes.removeTransaction);
  const toggleStatus = useMutation(api.transactions.toggleStatus);

  const [showEdit, setShowEdit] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [unlinkTarget, setUnlinkTarget] = useState<EnvelopeTx | null>(null);
  const [payContact, setPayContact] = useState<Doc<"contacts"> | null>(null);
  const [renewal, setRenewal] = useState<Renewal | null>(null);

  if (detail === undefined || detail === null) {
    return (
      <div className="animate-pulse space-y-4">
        <div className="h-8 bg-surface-elevated rounded-card w-1/2" />
        <div className="h-32 bg-surface-elevated rounded-card" />
      </div>
    );
  }

  const { envelope, totals, transactions, pending } = detail;
  const settled = transactions.filter((t) => t.status !== "pending");
  const isOpen = envelope.status === "open";
  const [inputYear, inputMonth] = toDateInput(envelope.date).split("-").map(Number);

  async function handleMarkPaid(id: Id<"transactions">): Promise<void> {
    const result = await toggleStatus({ id });
    if (result?.renewal) setRenewal(result.renewal);
  }

  async function handleUnlink(tx: EnvelopeTx): Promise<void> {
    if (tx.installmentGroupId) {
      setUnlinkTarget(tx);
      return;
    }
    await removeTransaction({ transactionId: tx._id });
  }

  async function handleRemove(): Promise<void> {
    setRemoving(true);
    await remove({ envelopeId });
    navigate("/finance", { replace: true });
  }

  function contactExpenses(contactId: Id<"contacts">): EnvelopeTx[] {
    return pending.filter((t) => t.type === "expense" && t.contactId === contactId);
  }

  return (
    <>
      <button
        type="button"
        onClick={() =>
          location.key === "default" ? navigate("/finance") : navigate(-1)
        }
        className="flex items-center gap-1.5 text-sm text-text-muted hover:text-text-secondary transition-colors mb-3"
      >
        <ArrowLeft size={16} /> Voltar
      </button>

      <header className="mb-5">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-bold text-text-primary break-words min-w-0">
            {envelope.name}
          </h1>
          <span
            className={`flex-shrink-0 mt-1.5 text-xs px-2 py-0.5 rounded-full ${
              isOpen
                ? "bg-accent-subtle text-accent"
                : "bg-surface-elevated text-text-muted"
            }`}
          >
            {isOpen ? ENVELOPE_LABELS.OPEN : ENVELOPE_LABELS.CLOSED}
          </span>
        </div>
        <p className="text-sm text-text-secondary mt-1">
          {envelope.typeName} · {formatEnvelopeDate(envelope.date)}
        </p>
        {envelope.description && (
          <p className="text-sm text-text-muted mt-2 whitespace-pre-line">
            {envelope.description}
          </p>
        )}
      </header>

      <section
        aria-label="Totais do envelope"
        className="bg-surface-card rounded-card border border-border-subtle shadow-card p-5 mb-4"
      >
        <div className="text-xs text-text-muted mb-0.5">{ENVELOPE_LABELS.NET}</div>
        <div className="text-3xl font-bold text-text-primary" data-testid="envelope-net">
          {formatBRL(totals.netCents)}
        </div>
        <div className="grid grid-cols-2 gap-3 mt-4 pt-4 border-t border-border-subtle">
          <div>
            <div className="text-xs text-text-muted">{ENVELOPE_LABELS.GROSS}</div>
            <div className="text-sm font-semibold text-text-primary">
              {formatBRL(totals.expenseCents)}
            </div>
          </div>
          <div>
            <div className="text-xs text-text-muted">{ENVELOPE_LABELS.RETURNED}</div>
            <div className="text-sm font-semibold text-accent">
              {formatBRL(totals.incomeCents)}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-3 gap-2 mb-6">
        <ActionButton icon={<Pencil size={16} />} label="Editar" onClick={() => setShowEdit(true)} />
        {isOpen ? (
          <ActionButton
            icon={<Lock size={16} />}
            label={ENVELOPE_LABELS.CLOSE}
            onClick={() => void close({ envelopeId })}
          />
        ) : (
          <ActionButton
            icon={<LockOpen size={16} />}
            label={ENVELOPE_LABELS.REOPEN}
            onClick={() => void reopen({ envelopeId })}
          />
        )}
        <ActionButton
          icon={<Trash2 size={16} />}
          label="Apagar"
          danger
          onClick={() => setConfirmRemove(true)}
        />
      </div>

      {pending.length > 0 && (
        <TxSection title={`Pendências (${pending.length})`} hint={formatBRL(totals.pendingCents)}>
          {pending.map((tx) => (
            <EnvelopeTxRow key={tx._id} tx={tx} onUnlink={() => void handleUnlink(tx)}>
              <div className="flex gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => void handleMarkPaid(tx._id)}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-button border border-accent text-accent hover:bg-accent-subtle transition-colors"
                >
                  <CheckCircle2 size={13} /> Marcar como pago
                </button>
                {tx.contact && tx.type === "expense" && (
                  <button
                    type="button"
                    onClick={() => setPayContact(tx.contact)}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-button border border-border text-text-secondary hover:border-accent hover:text-accent transition-colors"
                  >
                    <QrCode size={13} /> Pix
                  </button>
                )}
              </div>
            </EnvelopeTxRow>
          ))}
        </TxSection>
      )}

      <TxSection title={`Lançamentos (${settled.length})`}>
        {settled.length === 0 ? (
          <p className="text-sm text-text-muted text-center py-4">
            {transactions.length === 0
              ? "Nenhum lançamento neste envelope ainda."
              : "Nenhum lançamento pago ainda."}
          </p>
        ) : (
          settled.map((tx) => (
            <EnvelopeTxRow key={tx._id} tx={tx} onUnlink={() => void handleUnlink(tx)} />
          ))
        )}
      </TxSection>

      <button
        type="button"
        onClick={() => setShowAdd(true)}
        className="w-full flex items-center justify-center gap-2 py-3 rounded-button border border-dashed border-border text-text-secondary hover:border-accent hover:text-accent transition-colors"
      >
        <Plus size={18} /> Adicionar lançamentos
      </button>

      {showEdit && (
        <ResponsiveModal
          title={ENVELOPE_LABELS.EDIT_ENVELOPE}
          onClose={() => setShowEdit(false)}
          isOpen
        >
          <EnvelopeForm
            initial={{
              envelopeId,
              name: envelope.name,
              description: envelope.description,
              typeId: envelope.typeId,
              typeName: envelope.typeName,
              date: envelope.date,
            }}
            onSaved={() => setShowEdit(false)}
          />
        </ResponsiveModal>
      )}

      {showAdd && (
        <AddTransactionsModal
          envelopeId={envelopeId}
          initialMonth={inputMonth}
          initialYear={inputYear}
          onClose={() => setShowAdd(false)}
        />
      )}

      {confirmRemove && (
        <ConfirmDialog
          title="Apagar envelope?"
          message="O envelope some, mas os lançamentos ficam: só deixam de estar agrupados."
          confirmLabel="Apagar"
          danger
          onConfirm={() => void handleRemove()}
          onCancel={() => setConfirmRemove(false)}
        />
      )}

      {unlinkTarget && (
        <ConfirmDialog
          title="Tirar do envelope?"
          message={`"${unlinkTarget.name}" é parcelado: todas as ${unlinkTarget.totalInstallments ?? ""} parcelas saem juntas. O lançamento continua existindo.`}
          confirmLabel="Tirar"
          onConfirm={async () => {
            await removeTransaction({ transactionId: unlinkTarget._id });
            setUnlinkTarget(null);
          }}
          onCancel={() => setUnlinkTarget(null)}
        />
      )}

      {payContact && (
        <PixPayModal
          key={payContact._id}
          contact={payContact}
          expenses={contactExpenses(payContact._id)}
          onClose={() => setPayContact(null)}
        />
      )}

      {renewal && (
        <RenewRecurringDialog renewal={renewal} onDone={() => setRenewal(null)} />
      )}
    </>
  );
}

interface ActionButtonProps {
  icon: ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}

function ActionButton({ icon, label, onClick, danger = false }: ActionButtonProps): JSX.Element {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-center gap-1.5 py-2.5 text-sm font-medium rounded-button border border-border bg-surface-card transition-colors ${
        danger
          ? "text-text-secondary hover:border-status-error hover:text-status-error"
          : "text-text-secondary hover:border-accent hover:text-accent"
      }`}
    >
      {icon}
      {label}
    </button>
  );
}

interface TxSectionProps {
  title: string;
  hint?: string;
  children: ReactNode;
}

function TxSection({ title, hint, children }: TxSectionProps): JSX.Element {
  return (
    <section className="mb-5">
      <div className="flex items-center justify-between px-1 mb-2">
        <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider">
          {title}
        </h2>
        {hint && <span className="text-xs font-semibold text-status-warning">{hint}</span>}
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}

interface EnvelopeTxRowProps {
  tx: EnvelopeTx;
  onUnlink: () => void;
  children?: ReactNode;
}

function EnvelopeTxRow({ tx, onUnlink, children }: EnvelopeTxRowProps): JSX.Element {
  const isIncome = tx.type === "income";
  return (
    <div className="bg-surface-card rounded-card border border-border-subtle shadow-card flex items-start gap-3 px-4 py-3">
      <div className="flex-1 min-w-0">
        <div className="font-medium text-text-primary truncate text-sm">
          {tx.name}
          {tx.installmentNumber && tx.totalInstallments && (
            <span className="text-text-muted font-normal">
              {" "}
              ({tx.installmentNumber}/{tx.totalInstallments})
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap mt-1 text-xs text-text-muted">
          <span>
            {String(tx.competenceMonth).padStart(2, "0")}/{tx.competenceYear}
          </span>
          {tx.category && (
            <span className="flex items-center gap-1">
              {tx.category.icon && <span>{tx.category.icon}</span>}
              {tx.category.name}
            </span>
          )}
          {tx.contact && (
            <span className="flex items-center gap-0.5">
              <User size={10} /> {tx.contact.name}
            </span>
          )}
          {tx.creditCard && (
            <span className="flex items-center gap-0.5">
              <CreditCard size={10} /> {tx.creditCard.name}
            </span>
          )}
        </div>
        {children}
      </div>
      <div
        className={`font-bold text-sm flex-shrink-0 mt-0.5 ${isIncome ? "text-accent" : "text-text-primary"}`}
      >
        {isIncome ? "+" : "-"}
        {formatBRL(tx.amountCents)}
      </div>
      <button
        type="button"
        onClick={onUnlink}
        aria-label={`Tirar ${tx.name} do envelope`}
        title="Tirar do envelope"
        className="flex-shrink-0 p-1.5 text-text-muted hover:text-status-error transition-colors"
      >
        <X size={15} />
      </button>
    </div>
  );
}
