import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Doc, Id } from "../../convex/_generated/dataModel";
import { Plus, Pencil, Trash2, QrCode, User } from "lucide-react";
import { formatBRL } from "../lib/currency";
import {
  PIX_KEY_LABELS,
  PIX_KEY_TYPES,
  PixKeyType,
  detectPixKeyType,
  normalizePixKey,
} from "../lib/pix";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { PixPayModal } from "../components/PixPayModal";
import {
  FloatingActionButton,
  ResponsiveModal,
} from "../components/FloatingActionButton";

interface FormState {
  name: string;
  pixKey: string;
  pixKeyType: PixKeyType;
}

const EMPTY_FORM: FormState = { name: "", pixKey: "", pixKeyType: "cpf" };

export function ContactsPage() {
  const now = new Date();
  const currentMonth = now.getMonth() + 1;
  const currentYear = now.getFullYear();
  const contacts =
    useQuery(api.contacts.list, {
      upToMonth: currentMonth,
      upToYear: currentYear,
    }) ?? [];
  const [filter, setFilter] = useState<"period" | "all">("period");
  const inPeriod = (t: Doc<"transactions">) =>
    t.competenceYear * 12 + t.competenceMonth <=
    currentYear * 12 + currentMonth;
  const visible = (items: Doc<"transactions">[]) =>
    filter === "all" ? items : items.filter(inPeriod);
  const createContact = useMutation(api.contacts.create);
  const updateContact = useMutation(api.contacts.update);
  const disableContact = useMutation(api.contacts.disable);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<Id<"contacts"> | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [selectedId, setSelectedId] = useState<Id<"contacts"> | null>(null);
  const [disableTarget, setDisableTarget] = useState<Id<"contacts"> | null>(
    null,
  );
  const [payContact, setPayContact] = useState<Doc<"contacts"> | null>(null);

  const pending = useQuery(
    api.contacts.listPending,
    selectedId ? { contactId: selectedId } : "skip",
  );

  const keyIsEmpty = form.pixKey.trim() === "";
  const normalizedKey = keyIsEmpty
    ? null
    : normalizePixKey(form.pixKey, form.pixKeyType);
  const keyError = !keyIsEmpty && !normalizedKey;
  const canSave = form.name.trim() !== "" && !keyError;

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  }

  function openEdit(contact: Doc<"contacts">) {
    setEditingId(contact._id);
    setForm({
      name: contact.name,
      pixKey: contact.pixKey ?? "",
      pixKeyType: contact.pixKeyType ?? "cpf",
    });
    setShowForm(true);
  }

  function handleKeyChange(value: string) {
    const detected = detectPixKeyType(value);
    setForm((prev) => ({
      ...prev,
      pixKey: value,
      pixKeyType: detected ?? prev.pixKeyType,
    }));
  }

  async function handleSave() {
    if (!canSave) return;
    if (editingId) {
      await updateContact({
        id: editingId,
        name: form.name,
        pixKey: normalizedKey,
        pixKeyType: normalizedKey ? form.pixKeyType : null,
      });
    } else {
      await createContact({
        name: form.name,
        pixKey: normalizedKey ?? undefined,
        pixKeyType: normalizedKey ? form.pixKeyType : undefined,
      });
    }
    setShowForm(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
  }

  function shownCents(c: {
    pendingExpenseCents: number;
    periodExpenseCents: number;
  }) {
    return filter === "all" ? c.pendingExpenseCents : c.periodExpenseCents;
  }

  return (
    <div className="p-4 pb-24 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-text-primary">Contatos</h1>
          <p className="text-sm text-text-muted mt-0.5">
            {contacts.length} contato{contacts.length !== 1 ? "s" : ""}
          </p>
        </div>
        <button
          onClick={openCreate}
          className="hidden md:flex items-center gap-2 bg-accent text-surface-page px-4 py-2.5 rounded-button font-medium hover:bg-accent-hover transition-colors shadow-card"
        >
          <Plus size={18} />
          Novo Contato
        </button>
      </div>

      <div
        className="flex rounded-button overflow-hidden border border-border mb-4"
        role="group"
        aria-label="Filtro de pendências"
      >
        {(
          [
            ["period", "Período atual"],
            ["all", "Todos pendentes"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`flex-1 py-2 text-sm font-medium transition-colors ${
              filter === value
                ? "bg-accent text-surface-page"
                : "text-text-muted hover:bg-surface-elevated"
            }`}
            onClick={() => setFilter(value)}
            aria-pressed={filter === value}
          >
            {label}
          </button>
        ))}
      </div>

      {contacts.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-text-secondary font-medium">
            Nenhum contato cadastrado
          </p>
          <p className="text-text-muted text-sm mt-1">
            Cadastre pessoas e a chave Pix delas para pagar tudo de uma vez
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {contacts.map((contact) => {
            const isOpen = selectedId === contact._id;
            return (
              <div
                key={contact._id}
                className={`bg-surface-card rounded-card border shadow-card overflow-hidden ${
                  isOpen ? "border-accent" : "border-border-subtle"
                }`}
              >
                <div className="flex items-center gap-3 px-4 py-3">
                  <button
                    type="button"
                    className="flex-1 min-w-0 flex items-center gap-3 text-left"
                    onClick={() => setSelectedId(isOpen ? null : contact._id)}
                    aria-expanded={isOpen}
                  >
                    <span className="w-9 h-9 rounded-full bg-surface-elevated flex items-center justify-center flex-shrink-0">
                      <User size={18} className="text-text-muted" />
                    </span>
                    <span className="min-w-0">
                      <span className="block font-medium text-text-primary truncate">
                        {contact.name}
                      </span>
                      <span className="block text-xs text-text-muted truncate">
                        {contact.pixKey && contact.pixKeyType
                          ? `${PIX_KEY_LABELS[contact.pixKeyType]} · ${contact.pixKey}`
                          : "Sem chave Pix"}
                      </span>
                    </span>
                  </button>
                  <div className="text-right flex-shrink-0">
                    <div className="text-xs text-text-muted">A pagar</div>
                    <div
                      className={`text-sm font-semibold ${
                        shownCents(contact) > 0
                          ? "text-status-warning"
                          : "text-text-muted"
                      }`}
                    >
                      {formatBRL(shownCents(contact))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEdit(contact)}
                    className="p-1.5 rounded-button hover:bg-surface-elevated text-text-muted"
                    aria-label={`Editar ${contact.name}`}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDisableTarget(contact._id)}
                    className="p-1.5 rounded-button hover:bg-surface-elevated text-text-muted"
                    aria-label={`Remover ${contact.name}`}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>

                {isOpen && (
                  <div className="border-t border-border-subtle px-4 py-3 space-y-3">
                    {!pending ? null : visible(pending.expenses).length === 0 &&
                      visible(pending.incomes).length === 0 ? (
                      <p className="text-sm text-text-muted text-center py-2">
                        Nenhuma transação pendente com este contato
                      </p>
                    ) : (
                      <>
                        <PendingList
                          title="Despesas pendentes"
                          items={visible(pending.expenses)}
                        />
                        <PendingList
                          title="Receitas pendentes (a receber)"
                          items={visible(pending.incomes)}
                        />
                      </>
                    )}
                    {pending && visible(pending.expenses).length > 0 && (
                      <button
                        type="button"
                        onClick={() => setPayContact(contact)}
                        className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors flex items-center justify-center gap-2"
                      >
                        <QrCode size={18} />
                        Pagar com Pix
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <FloatingActionButton onClick={openCreate} ariaLabel="Novo contato" />

      {showForm && (
        <ResponsiveModal
          title={editingId ? "Editar Contato" : "Novo Contato"}
          onClose={() => setShowForm(false)}
          isOpen={showForm}
        >
          <div className="space-y-4">
            <div>
              <label
                htmlFor="contact-name"
                className="block text-sm font-medium text-text-secondary mb-1"
              >
                Nome *
              </label>
              <input
                id="contact-name"
                className="w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none"
                placeholder="Ex: João da Silva"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <label
                htmlFor="contact-key-type"
                className="block text-sm font-medium text-text-secondary mb-1"
              >
                Tipo da chave Pix
              </label>
              <select
                id="contact-key-type"
                className="w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary focus:border-accent outline-none"
                value={form.pixKeyType}
                onChange={(e) =>
                  setForm({ ...form, pixKeyType: e.target.value as PixKeyType })
                }
              >
                {PIX_KEY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {PIX_KEY_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="contact-key"
                className="block text-sm font-medium text-text-secondary mb-1"
              >
                Chave Pix
              </label>
              <input
                id="contact-key"
                className={`w-full px-3 py-2.5 rounded-input bg-surface-elevated border text-text-primary placeholder-text-muted outline-none ${
                  keyError
                    ? "border-status-error"
                    : "border-border focus:border-accent"
                }`}
                placeholder="CPF, CNPJ, celular, e-mail ou chave aleatória"
                value={form.pixKey}
                onChange={(e) => handleKeyChange(e.target.value)}
                aria-invalid={keyError}
              />
              {keyError && (
                <p className="text-xs text-status-error mt-1">
                  Chave inválida para o tipo {PIX_KEY_LABELS[form.pixKeyType]}.
                </p>
              )}
            </div>
            <button
              type="submit"
              onClick={handleSave}
              disabled={!canSave}
              className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
              aria-disabled={!canSave}
            >
              {editingId ? "Salvar" : "Criar Contato"}
            </button>
          </div>
        </ResponsiveModal>
      )}

      {disableTarget && (
        <ConfirmDialog
          title="Remover contato?"
          message="O contato será desativado. As transações vinculadas são mantidas."
          confirmLabel="Remover"
          danger
          onConfirm={async () => {
            await disableContact({ id: disableTarget });
            if (selectedId === disableTarget) setSelectedId(null);
            setDisableTarget(null);
          }}
          onCancel={() => setDisableTarget(null)}
        />
      )}

      {payContact && pending && (
        <PixPayModal
          key={payContact._id}
          contact={payContact}
          expenses={visible(pending.expenses)}
          onClose={() => setPayContact(null)}
        />
      )}
    </div>
  );
}

function PendingList({
  title,
  items,
}: {
  title: string;
  items: Doc<"transactions">[];
}) {
  if (items.length === 0) return null;
  const total = items.reduce((s, t) => s + t.amountCents, 0);
  return (
    <div>
      <div className="flex justify-between text-xs text-text-muted mb-1">
        <span>{title}</span>
        <span>{formatBRL(total)}</span>
      </div>
      <ul className="space-y-1">
        {items.map((t) => (
          <li
            key={t._id}
            className="flex justify-between text-sm text-text-primary"
          >
            <span className="truncate">
              {t.name}
              <span className="text-text-muted">
                {" "}
                · {t.competenceMonth.toString().padStart(2, "0")}/
                {t.competenceYear}
              </span>
            </span>
            <span className="font-medium">{formatBRL(t.amountCents)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
