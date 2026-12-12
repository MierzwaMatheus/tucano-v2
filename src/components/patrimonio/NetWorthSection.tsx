import { useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { NetWorthView } from "../../../convex/patrimonio/types";
import { ConfirmDialog } from "../ConfirmDialog";
import { SectionShell } from "./SectionShell";
import { BalancesEditor } from "./pots/BalancesEditor";
import { InvestmentForm, LoanForm, type InvestmentDraft, type LoanDraft } from "./pots/AccountForms";
import { NetWorthSummary } from "./pots/NetWorthSummary";
import { INVESTMENT_KIND_LABEL, errorMessage, formatBRL } from "./pots/format";

type Investment = NetWorthView["investments"][number];
type Loan = NetWorthView["loans"][number];

type Editor =
  | { type: "balances" }
  | { type: "investment"; item?: Investment }
  | { type: "loan"; item?: Loan }
  | null;

type Removal = { type: "investment"; item: Investment } | { type: "loan"; item: Loan } | null;

function currentMonth(): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  return { year: get("year"), month: get("month") };
}

export function NetWorthSection(): JSX.Element {
  const view = useQuery(api.patrimonio.netWorth.getNetWorth, {});
  const manageInvestment = useMutation(api.patrimonio.netWorth.manageInvestment);
  const manageLoan = useMutation(api.patrimonio.netWorth.manageLoan);
  const updateBalances = useMutation(api.patrimonio.netWorth.updateBalances);
  const [editor, setEditor] = useState<Editor>(null);
  const [removal, setRemoval] = useState<Removal>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(work: () => Promise<string>): Promise<boolean> {
    setError(null);
    setNotice(null);
    try {
      setNotice(await work());
      setEditor(null);
      return true;
    } catch (e) {
      setError(errorMessage(e));
      return false;
    }
  }

  const saveInvestment = (item: Investment | undefined) => (draft: InvestmentDraft) =>
    run(async () => {
      await manageInvestment(
        item
          ? { action: "update", id: item.id, ...draft }
          : { action: "create", ...draft },
      );
      return item ? "Investimento atualizado." : "Investimento adicionado.";
    });

  const saveLoan = (item: Loan | undefined) => (draft: LoanDraft) =>
    run(async () => {
      await manageLoan(item ? { action: "update", id: item.id, ...draft } : { action: "create", ...draft });
      return item ? "Empréstimo atualizado." : "Empréstimo adicionado.";
    });

  async function confirmRemoval(): Promise<void> {
    if (!removal) return;
    const target = removal;
    setRemoval(null);
    await run(async () => {
      if (target.type === "investment") await manageInvestment({ action: "deactivate", id: target.item.id });
      else await manageLoan({ action: "deactivate", id: target.item.id });
      return "Removido do patrimônio.";
    });
  }

  return (
    <SectionShell title="Patrimônio líquido">
      {view === undefined ? (
        <p className="text-text-muted text-sm">Carregando…</p>
      ) : (
        <>
          <NetWorthSummary view={view} now={currentMonth()} />

          <div className="mt-6 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setEditor({ type: "balances" })}
              disabled={view.investments.length + view.loans.length === 0}
              className="px-3 py-1.5 rounded-button border border-accent text-sm text-accent disabled:opacity-40"
            >
              Atualizar saldos
            </button>
            <button
              type="button"
              onClick={() => setEditor({ type: "investment" })}
              className="px-3 py-1.5 rounded-button border border-border text-sm text-text-primary"
            >
              Adicionar investimento ou conta
            </button>
            <button
              type="button"
              onClick={() => setEditor({ type: "loan" })}
              className="px-3 py-1.5 rounded-button border border-border text-sm text-text-primary"
            >
              Adicionar empréstimo
            </button>
          </div>

          {editor?.type === "balances" && (
            <div className="mt-4">
              <BalancesEditor
                investments={view.investments}
                loans={view.loans}
                onCancel={() => setEditor(null)}
                onSubmit={(input) =>
                  run(async () => {
                    const r = await updateBalances(input);
                    return r.xpAwarded > 0 ? "Saldos atualizados. +XP da semana." : "Saldos atualizados.";
                  })
                }
              />
            </div>
          )}
          {editor?.type === "investment" && (
            <div className="mt-4">
              <InvestmentForm initial={editor.item} onSubmit={saveInvestment(editor.item)} onCancel={() => setEditor(null)} />
            </div>
          )}
          {editor?.type === "loan" && (
            <div className="mt-4">
              <LoanForm initial={editor.item} onSubmit={saveLoan(editor.item)} onCancel={() => setEditor(null)} />
            </div>
          )}

          {view.investments.length > 0 && (
            <ul className="mt-6 space-y-2" aria-label="Investimentos e contas">
              {view.investments.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3 rounded-button border border-border-subtle px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm text-text-primary truncate">{i.name}</p>
                    <p className="text-xs text-text-muted truncate">
                      {INVESTMENT_KIND_LABEL[i.kind]}
                      {i.institution ? ` · ${i.institution}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-semibold text-text-primary">{formatBRL(i.balanceCents)}</span>
                    <button type="button" onClick={() => setEditor({ type: "investment", item: i })} className="text-xs text-text-secondary">
                      Editar
                    </button>
                    <button type="button" onClick={() => setRemoval({ type: "investment", item: i })} className="text-xs text-text-secondary">
                      Remover
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {view.loans.length > 0 && (
            <ul className="mt-3 space-y-2" aria-label="Empréstimos">
              {view.loans.map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 rounded-button border border-dashed border-border px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm text-text-primary truncate">{l.name}</p>
                    <p className="text-xs text-text-muted truncate">
                      {l.lender ?? "Empréstimo"}
                      {l.remainingInstallments != null ? ` · ${l.remainingInstallments} parcelas` : ""}
                      {l.monthlyPaymentCents != null ? ` de ${formatBRL(l.monthlyPaymentCents)}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-sm font-semibold text-text-primary">{formatBRL(l.balanceCents)}</span>
                    <button type="button" onClick={() => setEditor({ type: "loan", item: l })} className="text-xs text-text-secondary">
                      Editar
                    </button>
                    <button type="button" onClick={() => setRemoval({ type: "loan", item: l })} className="text-xs text-text-secondary">
                      Remover
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-status-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-3 text-sm text-text-secondary">
          {notice}
        </p>
      )}
      {removal && (
        <ConfirmDialog
          title="Remover do patrimônio?"
          message={`${removal.item.name} deixa de entrar na conta do patrimônio líquido.`}
          confirmLabel="Remover"
          danger
          onConfirm={confirmRemoval}
          onCancel={() => setRemoval(null)}
        />
      )}
    </SectionShell>
  );
}
