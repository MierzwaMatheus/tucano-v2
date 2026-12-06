import { useEffect, useMemo, useState } from "react";
import { useMutation } from "convex/react";
import QRCode from "qrcode";
import { Check, Copy } from "lucide-react";
import { api } from "../../convex/_generated/api";
import { Doc, Id } from "../../convex/_generated/dataModel";
import { formatBRL } from "../lib/currency";
import {
  buildPixPayload,
  maxDescriptionLength,
  normalizePixKey,
} from "../lib/pix";
import { ConfirmDialog } from "./ConfirmDialog";
import { RenewRecurringDialog, Renewal } from "./RenewRecurringDialog";
import { ResponsiveModal } from "./FloatingActionButton";

interface Props {
  contact: Doc<"contacts">;
  expenses: Doc<"transactions">[];
  onClose: () => void;
}

/** Competência depois do mês atual: fica desmarcada por padrão. */
function isFutureMonth(t: Doc<"transactions">): boolean {
  const now = new Date();
  const current = now.getFullYear() * 12 + now.getMonth();
  return t.competenceYear * 12 + (t.competenceMonth - 1) > current;
}

export function PixPayModal({ contact, expenses, onClose }: Props) {
  const [selected, setSelected] = useState<Set<Id<"transactions">>>(
    () => new Set(expenses.filter((t) => !isFutureMonth(t)).map((t) => t._id)),
  );
  const hasFuture = expenses.some(isFutureMonth);
  const [description, setDescription] = useState("");
  const [qrUrl, setQrUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [confirmPaid, setConfirmPaid] = useState(false);
  const [renewals, setRenewals] = useState<Renewal[]>([]);
  const markManyPaid = useMutation(api.transactions.markManyPaid);

  const selectedList = expenses.filter((t) => selected.has(t._id));
  const totalCents = selectedList.reduce((s, t) => s + t.amountCents, 0);

  const normalizedKey =
    contact.pixKey && contact.pixKeyType
      ? normalizePixKey(contact.pixKey, contact.pixKeyType)
      : null;
  const maxDescription = normalizedKey
    ? maxDescriptionLength(normalizedKey)
    : 0;

  const payload = useMemo(() => {
    if (!contact.pixKey || !contact.pixKeyType || totalCents <= 0) return "";
    try {
      return buildPixPayload({
        key: contact.pixKey,
        keyType: contact.pixKeyType,
        name: contact.name,
        amountCents: totalCents,
        description,
      });
    } catch {
      return "";
    }
  }, [contact, totalCents, description]);

  useEffect(() => {
    let cancelled = false;
    if (!payload) {
      setQrUrl("");
      return;
    }
    QRCode.toDataURL(payload, {
      margin: 1,
      width: 280,
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) setQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [payload]);

  function toggle(id: Id<"transactions">) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setCopied(false);
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(payload);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function handlePaid() {
    const result = await markManyPaid({ ids: selectedList.map((t) => t._id) });
    setConfirmPaid(false);
    if (result.renewals.length > 0) setRenewals(result.renewals);
    else onClose();
  }

  return (
    <ResponsiveModal title={`Pagar ${contact.name}`} onClose={onClose} isOpen>
      <div className="space-y-4">
        {!normalizedKey ? (
          <p className="text-sm text-status-warning">
            Este contato não tem uma chave Pix válida. Edite o contato para
            gerar o código.
          </p>
        ) : null}

        <div className="text-center">
          <div className="text-xs text-text-muted">Total selecionado</div>
          <div
            className="text-2xl font-bold text-text-primary"
            data-testid="pix-total"
          >
            {formatBRL(totalCents)}
          </div>
        </div>

        {hasFuture && (
          <p className="text-xs text-text-muted text-center">
            Meses futuros começam desmarcados. Marque os que quiser incluir.
          </p>
        )}

        <ul className="space-y-1.5" aria-label="Despesas pendentes">
          {expenses.map((t) => (
            <li key={t._id}>
              <label className="flex items-center gap-3 px-3 py-2 rounded-input bg-surface-elevated cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected.has(t._id)}
                  onChange={() => toggle(t._id)}
                  className="accent-accent w-4 h-4"
                />
                <span className="flex-1 min-w-0 text-sm text-text-primary truncate">
                  {t.name}
                  <span className="block text-xs text-text-muted">
                    {t.competenceMonth.toString().padStart(2, "0")}/
                    {t.competenceYear}
                  </span>
                </span>
                <span className="text-sm font-semibold text-text-primary">
                  {formatBRL(t.amountCents)}
                </span>
              </label>
            </li>
          ))}
        </ul>

        {normalizedKey && (
          <div>
            <label
              htmlFor="pix-description"
              className="block text-sm font-medium text-text-secondary mb-1"
            >
              Descrição do Pix (opcional)
            </label>
            <input
              id="pix-description"
              className="w-full px-3 py-2.5 rounded-input bg-surface-elevated border border-border text-text-primary placeholder-text-muted focus:border-accent outline-none"
              placeholder="Ex: Acerto de março"
              maxLength={maxDescription}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            <div className="text-xs text-text-muted text-right mt-1">
              {description.length}/{maxDescription}
            </div>
          </div>
        )}

        {payload ? (
          <div className="space-y-3">
            {qrUrl && (
              <img
                src={qrUrl}
                alt="QR Code do Pix"
                className="mx-auto w-56 h-56 rounded-card bg-white p-2"
              />
            )}
            <textarea
              readOnly
              rows={4}
              value={payload}
              aria-label="Pix copia e cola"
              data-testid="pix-payload"
              className="w-full px-3 py-2 rounded-input bg-surface-elevated border border-border text-text-secondary text-xs break-all resize-none outline-none"
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              type="button"
              onClick={handleCopy}
              className="w-full py-3 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors flex items-center justify-center gap-2"
            >
              {copied ? <Check size={18} /> : <Copy size={18} />}
              {copied ? "Copiado!" : "Copiar Pix copia e cola"}
            </button>
          </div>
        ) : (
          normalizedKey && (
            <p className="text-sm text-text-muted text-center">
              Selecione ao menos uma despesa para gerar o Pix.
            </p>
          )
        )}

        <button
          type="button"
          disabled={selectedList.length === 0}
          onClick={() => setConfirmPaid(true)}
          className="w-full py-3 border border-accent text-accent rounded-button font-semibold hover:bg-accent-subtle transition-colors disabled:opacity-50"
        >
          Paguei
        </button>
      </div>

      {renewals.length > 0 && (
        <RenewRecurringDialog
          key={renewals[0].id}
          renewal={renewals[0]}
          onDone={() => {
            const rest = renewals.slice(1);
            setRenewals(rest);
            if (rest.length === 0) onClose();
          }}
        />
      )}

      {confirmPaid && (
        <ConfirmDialog
          title="Marcar como pagas?"
          message={`${selectedList.length} despesa${selectedList.length !== 1 ? "s" : ""} (${formatBRL(totalCents)}) de ${contact.name} serão marcadas como pagas.`}
          confirmLabel="Paguei"
          onConfirm={handlePaid}
          onCancel={() => setConfirmPaid(false)}
        />
      )}
    </ResponsiveModal>
  );
}
