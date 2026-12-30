import type { JSX } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import { formatBRL, parseBRL } from "../../lib/currency";
import { formatMonthYear, todayInput } from "../../lib/dates";

interface Props {
  categoryId: Id<"categories">;
  value: string | null;
  onChange: (value: string) => void;
}

function toField(cents: number | null | undefined): string {
  return cents ? (cents / 100).toFixed(2).replace(".", ",") : "";
}

export function CategoryLimitField({
  categoryId,
  value,
  onChange,
}: Props): JSX.Element {
  const [year, month] = todayInput().split("-").map(Number);
  const details = useQuery(api.categoryLimits.get, { categoryId, month, year });
  const text = value ?? toField(details?.limitCents);
  const limitCents = parseBRL(text);

  return (
    <div>
      <label
        htmlFor="category-limit"
        className="block text-sm font-medium text-text-secondary mb-1"
      >
        Limite por mês (R$)
      </label>
      <input
        id="category-limit"
        inputMode="decimal"
        aria-describedby="category-limit-help"
        className="w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none"
        placeholder="Sem limite"
        value={text}
        disabled={!details}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id="category-limit-help" className="text-xs text-text-muted mt-1.5">
        {limitCents > 0 && details && details.committedCents > 0
          ? `${formatBRL(details.committedCents)} dos ${formatBRL(limitCents)} já estão comprometidos com contas fixas e parcelas deste mês.`
          : "Vale deste mês em diante. O Telegram avisa aos 80% e ao passar do limite."}
      </p>
      {details && details.history.length > 0 && (
        <details className="mt-2 text-xs text-text-muted">
          <summary className="cursor-pointer">Mudanças do limite</summary>
          <ul className="mt-1 space-y-1">
            {details.history.map((row) => (
              <li key={row.createdAt}>
                {formatMonthYear(row.fromMonth, row.fromYear)}:{" "}
                {row.limitCents === null
                  ? "sem limite"
                  : formatBRL(row.limitCents)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
