import { useState, type JSX } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import type { RewardView } from "../../../convex/patrimonio/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { SectionShell } from "./SectionShell";
import { errorMessage } from "./game/blueprint";
import { InventoryList, ReviewPanel, type ReviewAction } from "./game/ReviewPanel";

export const POTS_ANCHOR = "#potes";

export function ReviewSection(): JSX.Element {
  const review = useQuery(api.patrimonio.review.getWeeklyReview, {});
  const rewards = useQuery(api.patrimonio.chest.listRewards, {});
  const completeStep = useMutation(api.patrimonio.review.completeReviewStep);
  const openChest = useMutation(api.patrimonio.chest.openChest);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<RewardView | null>(null);
  const [confirmChest, setConfirmChest] = useState<Id<"weeklyReviews"> | null>(null);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onAction = (action: ReviewAction) => {
    if (action === "chest") {
      if (review?.id) setConfirmChest(review.id);
      return;
    }
    void run(() => completeStep({ step: action }));
  };

  const doOpen = (reviewId: Id<"weeklyReviews">) => {
    setConfirmChest(null);
    void run(async () => {
      const result = await openChest({ reviewId });
      setRevealed(result.reward);
    });
  };

  return (
    <SectionShell title="Revisão de domingo">
      {review ? (
        <div className="space-y-6">
          <ReviewPanel
            review={review}
            busy={busy}
            error={error}
            onAction={onAction}
            onOpenOldChest={(id) => setConfirmChest(id)}
            balancesHref={POTS_ANCHOR}
            revealed={revealed}
          />
          {rewards && <InventoryList rewards={rewards} />}
        </div>
      ) : (
        <p className="text-sm text-text-muted">Carregando…</p>
      )}
      {confirmChest && (
        <ConfirmDialog
          title="Abrir o baú?"
          message="O prêmio é sorteado na hora e não volta atrás."
          confirmLabel="Abrir"
          onConfirm={() => doOpen(confirmChest)}
          onCancel={() => setConfirmChest(null)}
        />
      )}
    </SectionShell>
  );
}
