import { useState, type JSX } from "react";
import { Plus, X } from "lucide-react";
import type { SeasonView } from "../../../../convex/patrimonio/types";

export interface SeasonFormValues {
  title: string;
  boss: string;
  startsAt?: number;
  chapters: { title: string; text: string }[];
  items: { name: string; description?: string }[];
}

interface Props {
  season: SeasonView | null;
  busy: boolean;
  error: string | null;
  onSubmit: (values: SeasonFormValues) => void;
  onCancel: () => void;
}

const input =
  "w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none";
const label = "block text-sm font-medium text-text-secondary mb-1";

function todayInput(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

export function SeasonForm({ season, busy, error, onSubmit, onCancel }: Props): JSX.Element {
  const [title, setTitle] = useState(season?.title ?? "");
  const [boss, setBoss] = useState(season?.boss ?? "");
  const [start, setStart] = useState(todayInput());
  const [chapters, setChapters] = useState(
    season?.chapters.map((c) => ({ title: c.title, text: c.text })) ?? [{ title: "", text: "" }],
  );
  const [items, setItems] = useState(
    season?.items.map((i) => ({ name: i.name, description: i.description ?? "" })) ?? [],
  );

  const submit = () => {
    onSubmit({
      title,
      boss,
      ...(season ? {} : { startsAt: Date.parse(`${start}T15:00:00Z`) }),
      chapters: chapters.filter((c) => c.title.trim()),
      items: items
        .filter((i) => i.name.trim())
        .map((i) => ({ name: i.name, ...(i.description.trim() ? { description: i.description } : {}) })),
    });
  };

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div>
        <label className={label} htmlFor="season-title">Título</label>
        <input id="season-title" className={input} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div>
        <label className={label} htmlFor="season-boss">Chefe</label>
        <input id="season-boss" className={input} value={boss} onChange={(e) => setBoss(e.target.value)} />
      </div>
      {!season && (
        <div>
          <label className={label} htmlFor="season-start">Começa em (dura 3 meses)</label>
          <input id="season-start" type="date" className={input} value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
      )}
      <fieldset className="space-y-2">
        <legend className={label}>Capítulos, na ordem em que saem no baú</legend>
        {chapters.map((c, i) => (
          <div key={i} className="space-y-1 rounded-card border border-dashed border-border p-2">
            <div className="flex gap-2">
              <input
                aria-label={`Título do capítulo ${i + 1}`}
                placeholder={`Capítulo ${i + 1}`}
                className={input}
                value={c.title}
                onChange={(e) => setChapters(chapters.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)))}
              />
              <button
                type="button"
                aria-label={`Tirar capítulo ${i + 1}`}
                onClick={() => setChapters(chapters.filter((_, j) => j !== i))}
                className="p-1.5 rounded-button hover:bg-surface-elevated text-text-muted"
              >
                <X size={16} />
              </button>
            </div>
            <textarea
              aria-label={`Texto do capítulo ${i + 1}`}
              placeholder="Texto do capítulo"
              rows={3}
              className={input}
              value={c.text}
              onChange={(e) => setChapters(chapters.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
            />
          </div>
        ))}
        <button
          type="button"
          onClick={() => setChapters([...chapters, { title: "", text: "" }])}
          className="flex items-center gap-1 text-sm text-accent"
        >
          <Plus size={14} /> Capítulo
        </button>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={label}>Itens</legend>
        {items.map((item, i) => (
          <div key={i} className="flex gap-2">
            <input
              aria-label={`Nome do item ${i + 1}`}
              placeholder="Nome"
              className={input}
              value={item.name}
              onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <input
              aria-label={`Descrição do item ${i + 1}`}
              placeholder="Descrição (opcional)"
              className={input}
              value={item.description}
              onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))}
            />
            <button
              type="button"
              aria-label={`Tirar item ${i + 1}`}
              onClick={() => setItems(items.filter((_, j) => j !== i))}
              className="p-1.5 rounded-button hover:bg-surface-elevated text-text-muted"
            >
              <X size={16} />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => setItems([...items, { name: "", description: "" }])}
          className="flex items-center gap-1 text-sm text-accent"
        >
          <Plus size={14} /> Item
        </button>
      </fieldset>
      {error && <p className="text-sm text-status-error">{error}</p>}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          className="flex-1 px-4 py-2.5 rounded-button border border-border text-text-secondary font-medium hover:bg-surface-elevated transition-colors"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={busy}
          className="flex-1 py-2.5 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
        >
          {season ? "Salvar temporada" : "Começar temporada"}
        </button>
      </div>
    </form>
  );
}
