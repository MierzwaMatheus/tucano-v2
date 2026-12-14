import { useState, type JSX } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Link } from "react-router-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import { formatBRL } from "../../lib/currency";
import { ENVELOPE_LABELS, formatEnvelopeDate } from "../../lib/envelopes";

type YearSummary = NonNullable<FunctionReturnType<typeof api.envelopes.yearSummary>>;
type TypeSummary = YearSummary["types"][number];

interface Props {
  year: number;
}

export function EnvelopesYearSection({ year }: Props): JSX.Element {
  const summary = useQuery(api.envelopes.yearSummary, { year });
  const [expanded, setExpanded] = useState<Id<"envelopeTypes"> | null>(null);

  if (summary === undefined) {
    return <div className="h-24 bg-surface-elevated rounded-card animate-pulse" />;
  }

  if (summary === null || summary.envelopeCount === 0) {
    return (
      <div className="bg-surface-card rounded-card border border-border-subtle shadow-card p-4 text-text-muted text-sm text-center">
        Nenhum envelope em {year}.
      </div>
    );
  }

  return (
    <div className="bg-surface-card rounded-card border border-border-subtle shadow-card">
      <div className="flex items-end justify-between px-4 pt-4 pb-3 border-b border-border-subtle">
        <div>
          <div className="text-xs text-text-muted">
            {summary.envelopeCount} envelope{summary.envelopeCount !== 1 ? "s" : ""} em {year}
          </div>
          <div className="text-xl font-bold text-text-primary">{formatBRL(summary.netCents)}</div>
        </div>
        {summary.openCount > 0 && (
          <span className="text-xs px-2 py-0.5 rounded-full bg-accent-subtle text-accent">
            {summary.openCount} {ENVELOPE_LABELS.IN_PROGRESS}
          </span>
        )}
      </div>
      <ul>
        {summary.types.map((type) => (
          <TypeRow
            key={type.typeId}
            type={type}
            year={year}
            isExpanded={expanded === type.typeId}
            onToggle={() => setExpanded(expanded === type.typeId ? null : type.typeId)}
          />
        ))}
      </ul>
    </div>
  );
}

interface TypeRowProps {
  type: TypeSummary;
  year: number;
  isExpanded: boolean;
  onToggle: () => void;
}

function TypeRow({ type, year, isExpanded, onToggle }: TypeRowProps): JSX.Element {
  return (
    <li className="border-b border-border-subtle last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isExpanded}
        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-surface-elevated transition-colors"
      >
        <span className="mt-0.5 text-text-muted">
          {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-text-primary truncate">
              {type.typeName}
              {type.isArchived && <span className="text-text-muted font-normal"> (arquivado)</span>}
            </span>
            <span className="text-sm font-semibold text-text-primary flex-shrink-0">
              {formatBRL(type.netCents)}
            </span>
          </span>
          <span className="block text-xs text-text-muted mt-0.5">
            {type.envelopeCount}× · média {formatBRL(type.averageNetCents)}
            {type.openCount > 0 && ` · ${type.openCount} ${ENVELOPE_LABELS.IN_PROGRESS}`}
          </span>
          {type.largest && (
            <span className="block text-xs text-text-muted truncate">
              Maior: {type.largest.name} ({formatBRL(type.largest.netCents)})
            </span>
          )}
        </span>
      </button>
      {isExpanded && <TypeEnvelopes typeId={type.typeId} year={year} />}
    </li>
  );
}

function TypeEnvelopes({ typeId, year }: { typeId: Id<"envelopeTypes">; year: number }): JSX.Element {
  const envelopes = useQuery(api.envelopes.listByTypeAndYear, { typeId, year });
  if (envelopes === undefined) {
    return <p className="px-11 pb-3 text-xs text-text-muted">Carregando...</p>;
  }
  return (
    <ul className="pb-2">
      {envelopes.map((envelope) => (
        <li key={envelope._id}>
          <Link
            to={`/envelopes/${envelope._id}`}
            className="flex items-center gap-3 pl-11 pr-4 py-2 hover:bg-surface-elevated transition-colors"
          >
            <span className="flex-1 min-w-0">
              <span className="block text-sm text-text-primary truncate">{envelope.name}</span>
              <span className="block text-xs text-text-muted">
                {formatEnvelopeDate(envelope.date)}
                {envelope.status === "open" && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-accent-subtle text-accent">
                    {ENVELOPE_LABELS.IN_PROGRESS}
                  </span>
                )}
              </span>
            </span>
            <span className="text-sm text-text-secondary flex-shrink-0">
              {formatBRL(envelope.netCents)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
