import { useState, type JSX } from "react";
import type { PatrimonioSettingsView } from "../../../../convex/patrimonio/types";
import { formatBRL, parseBRL } from "../../../lib/currency";
import { useMonetaryInput } from "../../../hooks/useMonetaryInput";

export interface SettingsValues {
  funBudgetCents: number;
  scrollMaxCents: number;
  reserveMonths: number;
  essentialMonthlyCents: number;
}

interface Props {
  settings: PatrimonioSettingsView;
  busy: boolean;
  error: string | null;
  saved: boolean;
  onSave: (values: SettingsValues) => void;
}

const input =
  "w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none";
const label = "block text-sm font-medium text-text-secondary mb-1";

function toField(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function SettingsForm({ settings, busy, error, saved, onSave }: Props): JSX.Element {
  const [fun, setFun] = useState(toField(settings.funBudgetCents));
  const [scroll, setScroll] = useState(toField(settings.scrollMaxCents));
  const [months, setMonths] = useState(String(settings.reserveMonths));
  const onFun = useMonetaryInput(fun, (f) => setFun(f));
  const [essential, setEssential] = useState(
    settings.essentialMonthlyCents > 0 ? toField(settings.essentialMonthlyCents) : "",
  );
  const onScroll = useMonetaryInput(scroll, (f) => setScroll(f));
  const onEssential = useMonetaryInput(essential, (f) => setEssential(f));
  const monthsNumber = Number(months);
  const essentialCents = parseBRL(essential);
  const baseCents = essentialCents > 0 ? essentialCents : settings.avgMonthlySpendCents;
  const previewTarget = Number.isFinite(monthsNumber) ? baseCents * monthsNumber : 0;

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          funBudgetCents: parseBRL(fun),
          scrollMaxCents: parseBRL(scroll),
          reserveMonths: monthsNumber,
          essentialMonthlyCents: essentialCents,
        });
      }}
    >
      <div>
        <label className={label} htmlFor="fun-budget">Verba de diversão do mês (R$)</label>
        <input id="fun-budget" inputMode="numeric" className={input} value={fun} onChange={onFun} placeholder="0,00" />
        <p className="text-xs text-text-muted mt-1">Os pergaminhos de compra livre saem daqui. Zero desliga os pergaminhos.</p>
      </div>
      <div>
        <label className={label} htmlFor="scroll-max">Teto de cada pergaminho (R$)</label>
        <input id="scroll-max" inputMode="numeric" className={input} value={scroll} onChange={onScroll} placeholder="0,00" />
      </div>
      <div>
        <label className={label} htmlFor="essential-monthly">Custo básico do mês (R$)</label>
        <input
          id="essential-monthly"
          inputMode="numeric"
          className={input}
          value={essential}
          onChange={onEssential}
          placeholder="0,00"
        />
        <p className="text-xs text-text-muted mt-1">
          Aluguel, contas, compras e uma folga. A reserva cobre isso. Vazio usa o gasto médio.
        </p>
      </div>
      <div>
        <label className={label} htmlFor="reserve-months">Meses da reserva de emergência</label>
        <input
          id="reserve-months"
          type="number"
          min={1}
          max={24}
          className={input}
          value={months}
          onChange={(e) => setMonths(e.target.value)}
        />
        <p className="text-xs text-text-muted mt-1">
          {essentialCents > 0 ? "Custo básico" : "Gasto médio"}:{" "}
          <span className="font-semibold text-text-secondary">{formatBRL(baseCents)}</span>/mês ·
          alvo da reserva: <span className="font-semibold text-accent">{formatBRL(previewTarget)}</span>
        </p>
      </div>
      {error && <p className="text-sm text-status-error">{error}</p>}
      {saved && !error && <p className="text-sm text-accent">Ajustes salvos.</p>}
      <button
        type="submit"
        disabled={busy}
        className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
      >
        Salvar ajustes
      </button>
    </form>
  );
}
