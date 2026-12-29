import { Component, useState, type JSX, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { Plus, RefreshCw } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { FloatingActionButton, ResponsiveModal } from "../components/FloatingActionButton";
import {
  RecurringActionDialog,
  type RecurringAction,
} from "../components/recurring/RecurringActionDialog";
import { RecurringCard } from "../components/recurring/RecurringCard";
import { RecurringForm } from "../components/recurring/RecurringForm";
import { formatBRL } from "../lib/currency";
import type { RecurringList, RecurringRule } from "../lib/recurring";

const NEW_LABEL = "Nova recorrência";

export function RecurringPage(): JSX.Element {
  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto">
      <RecurringErrorBoundary>
        <RecurringView />
      </RecurringErrorBoundary>
    </div>
  );
}

interface BoundaryProps {
  children: ReactNode;
}

export class RecurringErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="text-center py-16">
        <p className="text-text-secondary font-medium">
          Não deu para carregar suas assinaturas e contas fixas.
        </p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="mt-4 text-sm text-accent hover:text-accent-hover"
        >
          Tentar de novo
        </button>
      </div>
    );
  }
}

function RecurringView(): JSX.Element {
  const data = useQuery(api.recurring.list, {});
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<RecurringRule | null>(null);
  const [pending, setPending] = useState<{ rule: RecurringRule; action: RecurringAction } | null>(null);

  if (!data) {
    return (
      <div className="animate-pulse space-y-4" aria-label="Carregando">
        <div className="h-8 bg-surface-elevated rounded-card w-2/3" />
        <div className="h-32 bg-surface-elevated rounded-card" />
        <div className="h-16 bg-surface-elevated rounded-card" />
        <div className="h-16 bg-surface-elevated rounded-card" />
      </div>
    );
  }

  const open = data.rules.filter((r) => r.situation === "active" || r.situation === "paused");
  const expenses = open.filter((r) => r.type === "expense");
  const sections = [
    { title: "Assinaturas", rules: expenses.filter((r) => r.isSubscription) },
    { title: "Contas fixas", rules: expenses.filter((r) => !r.isSubscription) },
    { title: "Receitas", rules: open.filter((r) => r.type === "income") },
    { title: "Encerradas e canceladas", rules: data.rules.filter((r) => !open.includes(r)) },
  ].filter((section) => section.rules.length > 0);

  return (
    <>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h1 className="text-2xl font-bold text-text-primary">Assinaturas e contas fixas</h1>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="hidden md:flex flex-shrink-0 items-center gap-2 bg-accent text-surface-page px-4 py-2.5 rounded-button font-medium hover:bg-accent-hover transition-colors shadow-card"
        >
          <Plus size={18} /> {NEW_LABEL}
        </button>
      </div>

      {data.rules.length === 0 ? (
        <div className="text-center py-16">
          <RefreshCw size={28} className="mx-auto mb-3 text-text-muted" />
          <p className="text-text-secondary font-medium">Nada se repete por aqui ainda</p>
          <p className="text-text-muted text-sm mt-1">
            Cadastre uma assinatura, conta fixa ou receita e ela entra sozinha todo mês.
          </p>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="mt-4 text-sm font-medium text-accent hover:text-accent-hover"
          >
            {NEW_LABEL}
          </button>
        </div>
      ) : (
        <>
          <Totals totals={data.totals} />
          {sections.map((section) => (
            <section key={section.title} className="mb-6">
              <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider px-1 mb-2">
                {section.title} ({section.rules.length})
              </h2>
              <div className="space-y-2">
                {section.rules.map((rule) => (
                  <RecurringCard
                    key={rule._id}
                    rule={rule}
                    onEdit={() => setEditing(rule)}
                    onAction={(action) => setPending({ rule, action })}
                  />
                ))}
              </div>
            </section>
          ))}
        </>
      )}

      <FloatingActionButton onClick={() => setShowCreate(true)} ariaLabel={NEW_LABEL} />

      {showCreate && (
        <ResponsiveModal title={NEW_LABEL} onClose={() => setShowCreate(false)} isOpen>
          <RecurringForm onSaved={() => setShowCreate(false)} />
        </ResponsiveModal>
      )}
      {editing && (
        <ResponsiveModal title={`Alterar ${editing.name}`} onClose={() => setEditing(null)} isOpen>
          <RecurringForm rule={editing} onSaved={() => setEditing(null)} />
        </ResponsiveModal>
      )}
      {pending && (
        <RecurringActionDialog
          rule={pending.rule}
          action={pending.action}
          onDone={() => setPending(null)}
        />
      )}
    </>
  );
}

function Totals({ totals }: { totals: RecurringList["totals"] }): JSX.Element {
  const lines = [
    { label: "Assinaturas", total: totals.subscriptions },
    { label: "Contas fixas", total: totals.fixedBills },
    { label: "Receitas", total: totals.income },
  ];
  return (
    <section
      aria-label="Totais"
      className="bg-surface-card rounded-card border border-border-subtle shadow-card p-5 mb-6"
    >
      <p className="text-xs text-text-muted">Despesas ativas por mês</p>
      <p className="text-3xl font-bold text-text-primary">
        {formatBRL(totals.expenses.monthlyCents)}
      </p>
      <p className="text-sm text-text-secondary mt-1">
        <span className="font-semibold text-text-primary">
          {formatBRL(totals.expenses.yearlyCents)}
        </span>{" "}
        por ano
      </p>
      <dl className="mt-4 pt-4 border-t border-border-subtle space-y-2">
        {lines.map(({ label, total }) => (
          <div key={label} className="flex items-baseline justify-between gap-3 text-sm">
            <dt className="text-text-secondary">{label}</dt>
            <dd className="text-right">
              <span className="font-medium text-text-primary">{formatBRL(total.monthlyCents)}</span>
              <span className="block text-xs text-text-muted">
                {formatBRL(total.yearlyCents)} por ano
              </span>
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
