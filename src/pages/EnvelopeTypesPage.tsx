import { useState, type FormEvent, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { Archive, ArchiveRestore, Check, Mail, Pencil, Plus, X } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { Id } from "../../convex/_generated/dataModel";
import { envelopeErrorMessage } from "../lib/envelopes";

type EnvelopeType = FunctionReturnType<typeof api.envelopes.listTypes>[number];

const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none";

export function EnvelopeTypesPage(): JSX.Element {
  const types = useQuery(api.envelopes.listTypes, { includeArchived: true });
  const createType = useMutation(api.envelopes.createType);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const active = (types ?? []).filter((t) => !t.isArchived);
  const archived = (types ?? []).filter((t) => t.isArchived);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!name.trim()) return;
    setError(null);
    try {
      await createType({ name: name.trim() });
      setName("");
    } catch (e) {
      setError(envelopeErrorMessage(e));
    }
  }

  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-text-primary">Tipos de envelope</h1>
        <p className="text-sm text-text-muted mt-0.5">
          Agrupam envelopes parecidos no painel, como “Saída com amigos” ou “Viagem”.
        </p>
      </div>

      <form onSubmit={submit} className="flex gap-2 mb-2">
        <input
          aria-label="Nome do novo tipo"
          placeholder="Novo tipo"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className={INPUT_CLASS}
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="flex-shrink-0 flex items-center gap-1.5 px-4 rounded-button bg-accent text-surface-page font-medium hover:bg-accent-hover transition-colors disabled:opacity-50"
        >
          <Plus size={18} /> Criar
        </button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-status-error mb-2">
          {error}
        </p>
      )}

      <div className="mt-4 space-y-2">
        {types !== undefined && active.length === 0 && (
          <div className="text-center py-12">
            <Mail size={28} className="mx-auto mb-3 text-text-muted" />
            <p className="text-text-secondary font-medium">Nenhum tipo ainda</p>
            <p className="text-text-muted text-sm mt-1">
              Você também pode criar um tipo na hora de abrir um envelope.
            </p>
          </div>
        )}
        {active.map((t) => (
          <TypeRow key={t._id} type={t} />
        ))}
      </div>

      {archived.length > 0 && (
        <section className="mt-8">
          <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wider px-1 mb-2">
            Arquivados ({archived.length})
          </h2>
          <div className="space-y-2">
            {archived.map((t) => (
              <TypeRow key={t._id} type={t} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function TypeRow({ type }: { type: EnvelopeType }): JSX.Element {
  const updateType = useMutation(api.envelopes.updateType);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(type.name);
  const [error, setError] = useState<string | null>(null);

  async function save(typeId: Id<"envelopeTypes">, patch: { name?: string; isArchived?: boolean }): Promise<boolean> {
    setError(null);
    try {
      await updateType({ typeId, ...patch });
      return true;
    } catch (e) {
      setError(envelopeErrorMessage(e));
      return false;
    }
  }

  async function rename(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!name.trim()) return;
    if (await save(type._id, { name: name.trim() })) setEditing(false);
  }

  return (
    <div
      className={`bg-surface-card rounded-card border border-border-subtle shadow-card px-4 py-3 ${
        type.isArchived ? "opacity-70" : ""
      }`}
    >
      {editing ? (
        <form onSubmit={rename} className="flex items-center gap-2">
          <input
            aria-label={`Novo nome de ${type.name}`}
            autoFocus
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={INPUT_CLASS}
          />
          <button
            type="submit"
            aria-label="Salvar nome"
            className="p-1.5 text-accent hover:text-accent-hover transition-colors rounded-button hover:bg-surface-elevated"
          >
            <Check size={16} />
          </button>
          <button
            type="button"
            aria-label="Cancelar"
            onClick={() => {
              setEditing(false);
              setName(type.name);
              setError(null);
            }}
            className="p-1.5 text-text-muted hover:text-text-secondary transition-colors rounded-button hover:bg-surface-elevated"
          >
            <X size={16} />
          </button>
        </form>
      ) : (
        <div className="flex items-center gap-3">
          <Mail size={16} className="text-text-muted flex-shrink-0" />
          <span className="flex-1 min-w-0 font-medium text-text-primary truncate">
            {type.name}
          </span>
          <button
            type="button"
            onClick={() => setEditing(true)}
            aria-label={`Renomear ${type.name}`}
            className="p-1.5 text-text-muted hover:text-accent transition-colors rounded-button hover:bg-surface-elevated"
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            onClick={() => void save(type._id, { isArchived: !type.isArchived })}
            aria-label={type.isArchived ? `Reativar ${type.name}` : `Arquivar ${type.name}`}
            title={type.isArchived ? "Reativar" : "Arquivar"}
            className="p-1.5 text-text-muted hover:text-accent transition-colors rounded-button hover:bg-surface-elevated"
          >
            {type.isArchived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-status-error mt-2">
          {error}
        </p>
      )}
    </div>
  );
}
