import { useEffect, useRef, useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { Plus } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { Id } from "../../convex/_generated/dataModel";
import { CardForm } from "../components/cards/CardForm";
import { CardsErrorBoundary } from "../components/cards/CardsErrorBoundary";
import { CardTile } from "../components/cards/CardTile";
import { InvoicePanel } from "../components/cards/InvoicePanel";
import { ConfirmDialog } from "../components/ConfirmDialog";
import {
  FloatingActionButton,
  ResponsiveModal,
} from "../components/FloatingActionButton";
import {
  RenewRecurringDialog,
  Renewal,
} from "../components/RenewRecurringDialog";
import { formatBRL } from "../lib/currency";
import { CardSummary, invoiceErrorMessage, pluralize } from "../lib/invoices";
import { cn } from "../lib/utils";

export function CardsPage(): JSX.Element {
  return (
    <div className="p-4 pb-24 max-w-2xl lg:max-w-5xl mx-auto">
      <CardsErrorBoundary message="Não deu para carregar os cartões.">
        <CardsView />
      </CardsErrorBoundary>
    </div>
  );
}

function CardsView(): JSX.Element {
  const cards = useQuery(api.invoices.cardSummaries);
  const disableCard = useMutation(api.creditCards.disable);
  const enableCard = useMutation(api.creditCards.enable);
  const [selection, setSelection] = useState<
    Id<"creditCards"> | null | undefined
  >(undefined);
  const [isCreating, setIsCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<CardSummary | null>(null);
  const [disableTarget, setDisableTarget] = useState<CardSummary | null>(null);
  const [renewals, setRenewals] = useState<Renewal[]>([]);
  const [error, setError] = useState<string | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (selection)
      panelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [selection]);

  const enabledCount = (cards ?? []).filter((c) => c.isEnabled).length;
  const visible = (cards ?? []).filter((c) => c.isEnabled || c.owedCents > 0);
  const disabled = (cards ?? []).filter(
    (c) => !c.isEnabled && c.owedCents === 0,
  );
  const selected =
    selection === undefined
      ? visible.length === 1
        ? visible[0]
        : undefined
      : cards?.find((c) => c._id === selection);

  async function run(action: () => Promise<unknown>): Promise<void> {
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(invoiceErrorMessage(e));
    }
  }

  return (
    <>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">Cartões</h1>
          {cards && (
            <p className="text-sm text-text-muted mt-0.5">
              {pluralize(enabledCount, "cartão", "cartões")}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setIsCreating(true)}
          className="hidden md:flex items-center gap-2 bg-accent text-surface-page px-4 py-2.5 rounded-button font-medium hover:bg-accent-hover transition-colors shadow-card"
        >
          <Plus size={18} />
          Novo cartão
        </button>
      </div>

      {error && (
        <p role="alert" className="text-sm text-status-error mb-3">
          {error}
        </p>
      )}

      {cards === undefined ? (
        <div
          role="status"
          aria-label="Carregando cartões"
          className="animate-pulse space-y-3"
        >
          <div className="h-44 bg-surface-elevated rounded-card" />
          <div className="h-44 bg-surface-elevated rounded-card" />
        </div>
      ) : visible.length === 0 && !selected ? (
        <EmptyCards />
      ) : (
        <div
          className={cn(
            "grid gap-6 items-start",
            selected && "lg:grid-cols-2",
          )}
        >
          <div className="space-y-3 min-w-0">
            {visible.length === 0 && <EmptyCards />}
            {visible.map((card) => (
              <CardTile
                key={card._id}
                card={card}
                isSelected={selected?._id === card._id}
                onSelect={() =>
                  setSelection(selected?._id === card._id ? null : card._id)
                }
                onEdit={() => setEditTarget(card)}
                onDisable={() => setDisableTarget(card)}
                onEnable={() => void run(() => enableCard({ id: card._id }))}
              />
            ))}
          </div>
          {selected && (
            <div ref={panelRef} className="min-w-0 scroll-mt-4">
              <CardsErrorBoundary
                key={selected._id}
                message="Não deu para carregar a fatura."
              >
                <InvoicePanel card={selected} onRenewals={setRenewals} />
              </CardsErrorBoundary>
            </div>
          )}
        </div>
      )}

      {disabled.length > 0 && (
        <section className="mt-8">
          <h2 className="text-sm font-medium text-text-secondary mb-2">
            Desativados
          </h2>
          <ul className="space-y-2">
            {disabled.map((card) => (
              <li
                key={card._id}
                className="flex items-center justify-between gap-3 px-4 py-2 bg-surface-card rounded-card border border-border-subtle"
              >
                <span className="text-sm text-text-muted truncate">
                  {card.name}
                </span>
                <span className="flex flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelection(card._id)}
                    aria-label={`Ver faturas de ${card.name}`}
                    className="text-sm px-3 py-2 rounded-button text-text-secondary hover:bg-surface-elevated transition-colors"
                  >
                    Faturas
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void run(() => enableCard({ id: card._id }))
                    }
                    aria-label={`Reativar ${card.name}`}
                    className="text-sm px-3 py-2 rounded-button text-accent hover:bg-surface-elevated transition-colors"
                  >
                    Reativar
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <FloatingActionButton
        onClick={() => setIsCreating(true)}
        ariaLabel="Novo cartão"
      />

      {isCreating && (
        <ResponsiveModal
          title="Novo cartão"
          onClose={() => setIsCreating(false)}
          isOpen
        >
          <CardForm onDone={() => setIsCreating(false)} />
        </ResponsiveModal>
      )}

      {editTarget && (
        <ResponsiveModal
          title="Editar cartão"
          onClose={() => setEditTarget(null)}
          isOpen
        >
          <CardForm card={editTarget} onDone={() => setEditTarget(null)} />
        </ResponsiveModal>
      )}

      {renewals.length > 0 && (
        <RenewRecurringDialog
          key={renewals[0].id}
          renewal={renewals[0]}
          onDone={() => setRenewals(renewals.slice(1))}
        />
      )}

      {disableTarget && (
        <ConfirmDialog
          title="Remover cartão?"
          message={disableMessage(disableTarget)}
          confirmLabel="Remover"
          danger
          onConfirm={() => {
            const id = disableTarget._id;
            setDisableTarget(null);
            void run(() => disableCard({ id }));
          }}
          onCancel={() => setDisableTarget(null)}
        />
      )}
    </>
  );
}

export function disableMessage(card: CardSummary): string {
  return card.owedCents > 0
    ? `Ainda falta pagar ${formatBRL(card.owedCents)} neste cartão. Ele sai dos formulários, mas continua aqui até você quitar.`
    : "Ele sai dos formulários. Os lançamentos continuam guardados, e você pode reativar quando quiser.";
}

function EmptyCards(): JSX.Element {
  return (
    <div className="text-center py-16">
      <svg
        className="mx-auto mb-4 text-text-muted"
        width="80"
        height="40"
        viewBox="0 0 80 40"
        fill="currentColor"
        aria-hidden="true"
      >
        <line x1="0" y1="20" x2="80" y2="20" stroke="currentColor" />
        <circle cx="20" cy="20" r="2" />
        <circle cx="40" cy="20" r="2" />
        <circle cx="60" cy="20" r="2" />
      </svg>
      <p className="text-text-secondary font-medium">Nenhum cartão ativo</p>
      <p className="text-text-muted text-sm mt-1">
        Adicione um cartão para acompanhar as faturas
      </p>
    </div>
  );
}
