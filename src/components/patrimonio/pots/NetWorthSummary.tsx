import type { JSX } from "react";
import type { NetWorthView } from "../../../../convex/patrimonio/types";
import { NetWorthBreakdown } from "./NetWorthBreakdown";
import { NetWorthChart } from "./NetWorthChart";
import { formatBRL, signedBRL } from "./format";

interface Props {
  view: NetWorthView;
  now: { year: number; month: number };
}

export function variationSincePrevious(view: NetWorthView): number | null {
  const previous = view.history[view.history.length - 1];
  return previous ? view.netCents - previous.netCents : null;
}

export function NetWorthSummary({ view, now }: Props): JSX.Element {
  const variation = variationSincePrevious(view);
  const points = [...view.history, { year: now.year, month: now.month, netCents: view.netCents }];
  return (
    <div>
      <p className="text-4xl font-extrabold text-text-primary tracking-tight">{formatBRL(view.netCents)}</p>
      <p className="text-sm mt-1 text-text-secondary">
        {variation === null ? (
          "Sem mês anterior para comparar ainda."
        ) : (
          <>
            <span className={variation >= 0 ? "text-accent font-semibold" : "text-text-primary font-semibold"}>
              {signedBRL(variation)}
            </span>{" "}
            desde o mês anterior
          </>
        )}
      </p>
      <div className="mt-4">
        <NetWorthChart points={points} />
      </div>
      <NetWorthBreakdown view={view} />
    </div>
  );
}
