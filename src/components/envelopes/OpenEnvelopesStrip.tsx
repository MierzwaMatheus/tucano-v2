import type { JSX } from "react";
import { useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link } from "react-router-dom";
import { Mail } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { formatBRL } from "../../lib/currency";
import { ENVELOPE_LABELS } from "../../lib/envelopes";

export type EnvelopeSummary = FunctionReturnType<typeof api.envelopes.listOpen>[number];

interface Props {
  envelopes: EnvelopeSummary[];
}

export function OpenEnvelopesStrip({ envelopes }: Props): JSX.Element | null {
  const close = useMutation(api.envelopes.close);
  if (envelopes.length === 0) return null;

  return (
    <section aria-label="Envelopes abertos" className="mb-5">
      <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider px-1 mb-2 flex items-center gap-1.5">
        <Mail size={12} /> Envelopes abertos ({envelopes.length})
      </h2>
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4 md:mx-0 md:px-0 md:flex-wrap md:overflow-visible">
        {envelopes.map((envelope) => (
          <div
            key={envelope._id}
            className="flex-shrink-0 flex items-center gap-3 bg-surface-card rounded-card border border-border-subtle shadow-card pl-4 pr-2 py-2.5 min-w-[220px] max-w-[280px]"
          >
            <Link
              to={`/envelopes/${envelope._id}`}
              className="flex-1 min-w-0 group"
            >
              <div className="text-sm font-medium text-text-primary truncate group-hover:text-accent transition-colors">
                {envelope.name}
              </div>
              <div className="text-xs text-text-muted">
                {ENVELOPE_LABELS.NET}{" "}
                <span className="font-semibold text-text-primary">
                  {formatBRL(envelope.netCents)}
                </span>
              </div>
            </Link>
            <button
              type="button"
              onClick={() => void close({ envelopeId: envelope._id })}
              className="flex-shrink-0 px-3 py-1.5 text-xs font-medium rounded-button border border-border text-text-secondary hover:border-accent hover:text-accent transition-colors"
            >
              {ENVELOPE_LABELS.CLOSE}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
