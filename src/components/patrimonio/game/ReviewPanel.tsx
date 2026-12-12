import type { JSX } from "react";
import { Check } from "lucide-react";
import type { RewardView, RewardsView, WeeklyReviewView } from "../../../../convex/patrimonio/types";
import { formatBRL } from "../../../lib/currency";
import { cn } from "../../../lib/utils";
import { BlueprintPanel, formatDay } from "./blueprint";
import { Chest } from "./Chest";

export type ReviewAction = "transfers" | "balances" | "bestiary" | "chest";

export const REWARD_LABEL: Record<RewardView["kind"], string> = {
  item: "Item",
  decoration: "Decoração",
  chapter: "Capítulo",
  scroll: "Pergaminho",
};

interface Props {
  review: WeeklyReviewView;
  busy: boolean;
  error: string | null;
  onAction: (action: ReviewAction) => void;
  onOpenOldChest: (reviewId: WeeklyReviewView["pendingChests"][number]["reviewId"]) => void;
  balancesHref: string;
  revealed: RewardView | null;
}

interface Step {
  key: ReviewAction;
  title: string;
  done: boolean;
  detail: string;
  actionLabel: string;
}

export function ReviewPanel({ review, busy, error, onAction, onOpenOldChest, balancesHref, revealed }: Props): JSX.Element {
  const pending = review.pendingTransfers.length;
  const steps: Step[] = [
    {
      key: "transfers",
      title: "Transferências pendentes",
      done: review.steps.transfersConfirmed,
      detail:
        pending === 0
          ? "Nenhuma transferência esperando confirmação."
          : `${pending} ${pending === 1 ? "transferência sugerida espera" : "transferências sugeridas esperam"} você confirmar na caixinha real.`,
      actionLabel: "Revisei",
    },
    {
      key: "balances",
      title: "Saldos dos potes",
      done: review.steps.balancesUpdated,
      detail: "Confira se o saldo de cada pote bate com o do banco.",
      actionLabel: "Saldos em dia",
    },
    {
      key: "bestiary",
      title: "Bestiário da semana",
      done: review.steps.bestiarySeen,
      detail: "Veja quais criaturas apareceram nos últimos 7 dias.",
      actionLabel: "Vi o bestiário",
    },
    {
      key: "chest",
      title: "Baú",
      done: review.steps.chestOpened,
      detail: "O prêmio da semana.",
      actionLabel: "Abrir o baú",
    },
  ];
  const current = steps.findIndex((s) => !s.done);

  return (
    <div className="space-y-4">
      {review.isReviewDay && review.status !== "done" && (
        <p className="text-sm text-accent">Domingo, 18h: hora da revisão.</p>
      )}
      <ol className="space-y-2">
        {steps.map((step, i) => {
          const isCurrent = i === current;
          const locked = current !== -1 && i > current;
          return (
            <li
              key={step.key}
              className={cn(
                "flex gap-3 rounded-card border p-3",
                step.done ? "border-accent" : locked ? "border-dashed border-border" : "border-border",
              )}
            >
              <span
                className={cn(
                  "mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border text-xs font-bold",
                  step.done ? "border-accent bg-accent text-surface-page" : "border-border text-text-muted",
                )}
              >
                {step.done ? <Check size={14} aria-label="feito" /> : i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className={cn("font-semibold", locked ? "text-text-muted" : "text-text-primary")}>{step.title}</p>
                <p className="text-sm text-text-muted">{step.detail}</p>
                {isCurrent && step.key === "balances" && (
                  <a href={balancesHref} className="text-sm text-accent underline-offset-2 hover:underline">
                    Ir para os potes
                  </a>
                )}
                {isCurrent && step.key === "chest" && (
                  <div className="mt-2 flex justify-center">
                    <Chest open={false} />
                  </div>
                )}
                {isCurrent && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onAction(step.key)}
                    className="mt-2 w-full py-2.5 bg-accent text-surface-page rounded-button font-semibold hover:bg-accent-hover transition-colors disabled:opacity-50"
                  >
                    {step.actionLabel}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {error && <p className="text-sm text-status-error">{error}</p>}
      {revealed && <RewardReveal reward={revealed} animate />}
      {review.reward && review.reward.id !== revealed?.id && <RewardReveal reward={review.reward} />}
      {review.pendingChests.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm text-text-secondary">Baús de semanas anteriores ainda fechados:</p>
          {review.pendingChests.map((c) => (
            <button
              key={c.reviewId}
              type="button"
              disabled={busy}
              onClick={() => onOpenOldChest(c.reviewId)}
              className="w-full py-2.5 border border-accent text-accent rounded-button font-semibold disabled:opacity-50"
            >
              Abrir o baú da semana de {formatDay(Date.parse(`${c.weekStart}T15:00:00Z`))}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function RewardReveal({ reward, animate = false }: { reward: RewardView; animate?: boolean }): JSX.Element {
  return (
    <BlueprintPanel className="border-accent">
      <div className="flex items-center gap-4">
        <Chest open animate={animate} />
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wide text-text-muted">{REWARD_LABEL[reward.kind]}</p>
          <p className="text-lg font-bold text-accent">{reward.name}</p>
          {reward.maxCents !== null && (
            <p className="text-sm text-text-primary">Até {formatBRL(reward.maxCents)}</p>
          )}
          {reward.description && <p className="text-sm text-text-muted">{reward.description}</p>}
        </div>
      </div>
    </BlueprintPanel>
  );
}

export function InventoryList({ rewards }: { rewards: RewardsView }): JSX.Element {
  return (
    <div className="space-y-3">
      <div className="flex items-baseline justify-between">
        <p className="font-semibold text-text-primary">Pergaminhos disponíveis</p>
        <p className="text-xs text-text-muted">verba de diversão: {formatBRL(rewards.funBudgetLeftCents)}</p>
      </div>
      {rewards.scrolls.length === 0 ? (
        <p className="text-sm text-text-muted">Nenhum pergaminho guardado.</p>
      ) : (
        <ul className="space-y-1">
          {rewards.scrolls.map((s) => (
            <li key={s.id} className="flex justify-between text-sm">
              <span className="text-text-secondary">{s.name}</span>
              <span className="font-semibold text-accent">até {formatBRL(s.maxCents ?? 0)}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="font-semibold text-text-primary">Inventário</p>
      {rewards.inventory.length === 0 ? (
        <p className="text-sm text-text-muted">O primeiro prêmio sai no baú da revisão.</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {rewards.inventory.map((r) => (
            <li key={r.id} className="rounded-button border border-border px-2.5 py-1 text-xs text-text-secondary">
              <span className="text-text-muted">{REWARD_LABEL[r.kind]}:</span> {r.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
