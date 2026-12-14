import { useMemo, useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { Search } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { formatBRL } from "../../lib/currency";
import { envelopeErrorMessage } from "../../lib/envelopes";
import { MonthNavigator } from "../MonthNavigator";
import { ResponsiveModal } from "../FloatingActionButton";

interface Props {
  envelopeId: Id<"envelopes">;
  initialMonth: number;
  initialYear: number;
  onClose: () => void;
}

function matches(search: string, ...fields: Array<string | undefined>): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  return fields.some((f) => f?.toLowerCase().includes(needle));
}

export function AddTransactionsModal({
  envelopeId,
  initialMonth,
  initialYear,
  onClose,
}: Props): JSX.Element {
  const [month, setMonth] = useState(initialMonth);
  const [year, setYear] = useState(initialYear);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<Id<"transactions">>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const transactions = useQuery(api.transactions.listByPeriod, { month, year });
  const addTransactions = useMutation(api.envelopes.addTransactions);

  const visible = useMemo(
    () =>
      (transactions ?? []).filter((t) =>
        matches(search, t.name, t.description, t.category?.name, t.contact?.name),
      ),
    [transactions, search],
  );

  function toggle(id: Id<"transactions">): void {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function submit(): Promise<void> {
    if (selected.size === 0) return;
    setSaving(true);
    setError(null);
    try {
      await addTransactions({ envelopeId, transactionIds: [...selected] });
      onClose();
    } catch (e) {
      setError(envelopeErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <ResponsiveModal title="Adicionar lançamentos" onClose={onClose} isOpen>
      <div className="space-y-4">
        <div className="flex justify-center">
          <MonthNavigator
            month={month}
            year={year}
            onChange={(m, y) => {
              setMonth(m);
              setYear(y);
            }}
          />
        </div>

        <div className="relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted"
          />
          <input
            type="search"
            aria-label="Buscar lançamento"
            placeholder="Buscar por nome, categoria ou contato"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none"
          />
        </div>

        {transactions === undefined ? (
          <p className="text-sm text-text-muted text-center py-6">Carregando...</p>
        ) : visible.length === 0 ? (
          <p className="text-sm text-text-muted text-center py-6">
            Nenhum lançamento neste mês.
          </p>
        ) : (
          <ul className="space-y-1.5 max-h-[45vh] overflow-y-auto" aria-label="Lançamentos do mês">
            {visible.map((t) => {
              const here = t.envelope?._id === envelopeId;
              const elsewhere = t.envelope && !here ? t.envelope.name : null;
              return (
                <li key={t._id}>
                  <label
                    className={`flex items-center gap-3 px-3 py-2 rounded-input bg-surface-elevated ${
                      here ? "opacity-50" : "cursor-pointer"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={here || selected.has(t._id)}
                      disabled={here}
                      onChange={() => toggle(t._id)}
                      className="accent-accent w-4 h-4"
                    />
                    <span className="flex-1 min-w-0 text-sm text-text-primary">
                      <span className="block truncate">
                        {t.name}
                        {t.installmentNumber && t.totalInstallments && (
                          <span className="text-text-muted">
                            {" "}
                            ({t.installmentNumber}/{t.totalInstallments})
                          </span>
                        )}
                      </span>
                      <span className="block text-xs text-text-muted truncate">
                        {here
                          ? "Já está neste envelope"
                          : elsewhere
                            ? `Sai de "${elsewhere}"`
                            : (t.category?.name ?? (t.type === "income" ? "Receita" : "Despesa"))}
                      </span>
                    </span>
                    <span
                      className={`text-sm font-semibold ${
                        t.type === "income" ? "text-accent" : "text-text-primary"
                      }`}
                    >
                      {t.type === "income" ? "+" : "-"}
                      {formatBRL(t.amountCents)}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        <p className="text-xs text-text-muted">
          Parcelado entra inteiro: escolher uma parcela traz todas.
        </p>

        {error && (
          <p role="alert" className="text-sm text-status-error">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={() => void submit()}
          disabled={selected.size === 0 || saving}
          className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
        >
          {selected.size === 0
            ? "Escolha os lançamentos"
            : `Adicionar ${selected.size} lançamento${selected.size !== 1 ? "s" : ""}`}
        </button>
      </div>
    </ResponsiveModal>
  );
}
