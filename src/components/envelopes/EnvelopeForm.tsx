import { useState, type FormEvent, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Id } from "../../../convex/_generated/dataModel";
import {
  envelopeErrorMessage,
  fromDateInput,
  toDateInput,
  todayInput,
} from "../../lib/envelopes";

const NEW_TYPE = "__new__";

const INPUT_CLASS =
  "w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none";

export interface EnvelopeFormInitial {
  envelopeId: Id<"envelopes">;
  name: string;
  description?: string;
  typeId: Id<"envelopeTypes">;
  typeName: string;
  date: number;
}

interface Props {
  initial?: EnvelopeFormInitial;
  onSaved: (envelopeId: Id<"envelopes">) => void;
}

export function EnvelopeForm({ initial, onSaved }: Props): JSX.Element {
  const loadedTypes = useQuery(api.envelopes.listTypes, {});
  const types = loadedTypes ?? [];
  const create = useMutation(api.envelopes.create);
  const update = useMutation(api.envelopes.update);

  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [typeChoice, setTypeChoice] = useState<string>(initial?.typeId ?? "");
  const [newTypeName, setNewTypeName] = useState("");
  const [date, setDate] = useState(
    initial ? toDateInput(initial.date) : todayInput(),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const initialTypeArchived =
    loadedTypes !== undefined && !!initial && types.every((t) => t._id !== initial.typeId);
  const showNewType = typeChoice === NEW_TYPE || (types.length === 0 && !initial);
  const typeReady = showNewType ? newTypeName.trim() !== "" : typeChoice !== "";
  const ready = name.trim() !== "" && typeReady && date !== "";

  function typeArgs():
    | { typeId: Id<"envelopeTypes"> }
    | { typeName: string }
    | Record<string, never> {
    if (showNewType) return { typeName: newTypeName.trim() };
    if (initial && typeChoice === initial.typeId) return {};
    return { typeId: typeChoice as Id<"envelopeTypes"> };
  }

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!ready) return;
    setSaving(true);
    setError(null);
    try {
      if (initial) {
        await update({
          envelopeId: initial.envelopeId,
          name: name.trim(),
          description: description.trim() || null,
          date: fromDateInput(date),
          ...typeArgs(),
        });
        onSaved(initial.envelopeId);
      } else {
        const envelopeId = await create({
          name: name.trim(),
          description: description.trim() || undefined,
          date: fromDateInput(date),
          ...typeArgs(),
        });
        onSaved(envelopeId);
      }
    } catch (e) {
      setError(envelopeErrorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label
          htmlFor="envelope-name"
          className="block text-sm font-medium text-text-secondary mb-1"
        >
          Nome *
        </label>
        <input
          id="envelope-name"
          className={INPUT_CLASS}
          placeholder="Ex: Saída 13/12"
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div>
        <label
          htmlFor="envelope-type"
          className="block text-sm font-medium text-text-secondary mb-1"
        >
          Tipo *
        </label>
        {(types.length > 0 || initial) && (
          <select
            id="envelope-type"
            className={INPUT_CLASS}
            value={typeChoice}
            onChange={(e) => setTypeChoice(e.target.value)}
          >
            <option value="">Escolha um tipo</option>
            {initialTypeArchived && initial && (
              <option value={initial.typeId}>
                {initial.typeName} (arquivado)
              </option>
            )}
            {types.map((t) => (
              <option key={t._id} value={t._id}>
                {t.name}
              </option>
            ))}
            <option value={NEW_TYPE}>+ Novo tipo</option>
          </select>
        )}
        {showNewType && (
          <input
            id={types.length > 0 || initial ? "envelope-new-type" : "envelope-type"}
            aria-label="Nome do novo tipo"
            className={`${INPUT_CLASS} ${types.length > 0 || initial ? "mt-2" : ""}`}
            placeholder="Ex: Saída com amigos"
            maxLength={80}
            value={newTypeName}
            onChange={(e) => setNewTypeName(e.target.value)}
          />
        )}
      </div>

      <div>
        <label
          htmlFor="envelope-date"
          className="block text-sm font-medium text-text-secondary mb-1"
        >
          Data
        </label>
        <input
          id="envelope-date"
          type="date"
          className={INPUT_CLASS}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </div>

      <div>
        <label
          htmlFor="envelope-description"
          className="block text-sm font-medium text-text-secondary mb-1"
        >
          Descrição (opcional)
        </label>
        <textarea
          id="envelope-description"
          className={`${INPUT_CLASS} resize-none`}
          placeholder="Quem foi, onde, o combinado..."
          rows={3}
          maxLength={500}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      {error && (
        <p role="alert" className="text-sm text-status-error">
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={!ready || saving}
        className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
      >
        {initial ? "Salvar" : "Criar envelope"}
      </button>
    </form>
  );
}
