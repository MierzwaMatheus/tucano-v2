import { useState, type JSX } from "react";
import { useMutation } from "convex/react";
import { formatBRL } from "../../../lib/currency";
import { api } from "../../../../convex/_generated/api";
import type { RewardView, WishView } from "../../../../convex/patrimonio/types";
import { TRIGGER_LABELS, errorMessage, formatRelease, formatRemaining } from "./format";

type Decision = "buy" | "give_up" | "scroll";

function useDecide(wish: WishView) {
  const decideWish = useMutation(api.patrimonio.wishes.decideWish);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function decide(decision: Decision, scroll?: RewardView): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const r = await decideWish({
        wishId: wish.id,
        decision,
        ...(scroll ? { scrollRewardId: scroll.id } : {}),
      });
      if (r.warning) setNotice(r.warning);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { decide, error, notice, busy };
}

interface WishLineProps {
  wish: WishView;
}

function WishLine({ wish }: WishLineProps): JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <div className="min-w-0">
        <p className="text-text-primary font-medium truncate">{wish.name}</p>
        <p className="text-xs text-text-muted">
          {TRIGGER_LABELS[wish.trigger]}
          {wish.triggerNote ? ` · ${wish.triggerNote}` : ""}
        </p>
      </div>
      <p className="text-text-primary font-bold tabular-nums">{formatBRL(wish.amountCents)}</p>
    </div>
  );
}

interface WaitingProps {
  wish: WishView;
  scroll: RewardView | null;
}

export function WaitingWishCard({ wish, scroll }: WaitingProps): JSX.Element {
  const { decide, error, busy } = useDecide(wish);
  return (
    <li className="border border-dashed border-border rounded-card p-4">
      <WishLine wish={wish} />
      <div className="flex items-center justify-between mt-2 text-sm">
        <span className="text-text-secondary">{formatRelease(wish.releaseAt)}</span>
        <span className="text-text-muted">{formatRemaining(wish.remainingMs)}</span>
      </div>
      {scroll && (
        <button
          type="button"
          disabled={busy}
          onClick={() => decide("scroll", scroll)}
          className="mt-3 w-full px-3 py-2 rounded-button border border-accent text-accent text-sm hover:bg-accent-subtle transition-colors disabled:opacity-40"
        >
          Usar pergaminho ({scroll.name})
        </button>
      )}
      {error && <p className="mt-2 text-sm text-status-error">{error}</p>}
    </li>
  );
}

interface DueProps {
  wish: WishView;
}

export function DueWishCard({ wish }: DueProps): JSX.Element {
  const { decide, error, notice, busy } = useDecide(wish);
  return (
    <li className="border border-accent rounded-card p-4 bg-surface-elevated">
      <WishLine wish={wish} />
      <p className="mt-2 text-sm text-text-secondary">O prazo acabou. Ainda faz sentido?</p>
      <div className="flex gap-2 mt-3">
        <button
          type="button"
          disabled={busy}
          onClick={() => decide("buy")}
          className="flex-1 px-3 py-2.5 rounded-button border border-border text-text-primary font-medium hover:bg-surface-card transition-colors disabled:opacity-40"
        >
          Ainda quero
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => decide("give_up")}
          className="flex-1 px-3 py-2.5 rounded-button bg-accent text-surface-page font-medium hover:bg-accent-hover transition-colors disabled:opacity-40"
        >
          Desisti
        </button>
      </div>
      {notice && <p className="mt-2 text-sm text-status-warning">{notice}</p>}
      {error && <p className="mt-2 text-sm text-status-error">{error}</p>}
    </li>
  );
}
