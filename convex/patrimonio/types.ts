import type { Doc, Id } from "../_generated/dataModel";
import type { WaitTier } from "../lib/patrimonio";

export type WishTrigger = Doc<"wishes">["trigger"];
export type WishStatus = Doc<"wishes">["status"];
export type PotKind = Doc<"savingsPots">["kind"];
export type PotStatus = Doc<"savingsPots">["status"];
export type MovementType = Doc<"potMovements">["type"];
export type MovementStatus = Doc<"potMovements">["status"];
export type InvestmentKind = Doc<"investments">["kind"];
export type RewardKind = Doc<"rewards">["kind"];
export type XpAction = Doc<"xpEvents">["action"];

export interface WishView {
  id: Id<"wishes">;
  name: string;
  amountCents: number;
  trigger: WishTrigger;
  triggerNote: string | null;
  tier: WaitTier;
  status: WishStatus;
  createdAt: number;
  releaseAt: number;
  remainingMs: number;
  resolvedAt: number | null;
  suggestedTransferCents: number;
  minTransferCents: number;
  transferredCents: number | null;
  potId: Id<"savingsPots"> | null;
}

export interface PotMovementView {
  id: Id<"potMovements">;
  type: MovementType;
  amountCents: number;
  status: MovementStatus;
  reason: string | null;
  wishId: Id<"wishes"> | null;
  releaseAt: number | null;
  confirmedAt: number | null;
  createdAt: number;
}

export interface PotView {
  id: Id<"savingsPots">;
  name: string;
  kind: PotKind;
  status: PotStatus;
  targetCents: number;
  balanceCents: number;
  builtMaxCents: number;
  progressPct: number;
  isNextInQueue: boolean;
  instantWithdrawal: boolean;
  pendingMovements: PotMovementView[];
  completedAt: number | null;
}

export interface NetWorthBreakdown {
  potsCents: number;
  investmentsCents: number;
  checkingCents: number;
  openInvoicesCents: number;
  futureInstallmentsCents: number;
  loansCents: number;
}

export interface NetWorthHistoryPoint {
  year: number;
  month: number;
  netCents: number;
}

export interface NetWorthView {
  assetsCents: number;
  debtsCents: number;
  netCents: number;
  breakdown: NetWorthBreakdown;
  investments: {
    id: Id<"investments">;
    name: string;
    kind: InvestmentKind;
    institution: string | null;
    balanceCents: number;
    updatedAt: number;
  }[];
  loans: {
    id: Id<"loans">;
    name: string;
    lender: string | null;
    balanceCents: number;
    monthlyPaymentCents: number | null;
    remainingInstallments: number | null;
  }[];
  history: NetWorthHistoryPoint[];
}

export interface HeroView {
  xp: number;
  level: number;
  levelStartXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  recentEvents: {
    action: XpAction;
    xp: number;
    createdAt: number;
  }[];
  seasonEncountersWon: number;
}

export interface FortressPartView {
  builtPct: number;
  currentPct: number;
}

export interface FortressView {
  reserve: FortressPartView & {
    potId: Id<"savingsPots"> | null;
    balanceCents: number;
    targetCents: number;
    reserveMonths: number;
  };
  goals: (FortressPartView & {
    potId: Id<"savingsPots">;
    name: string;
    status: PotStatus;
    balanceCents: number;
    targetCents: number;
  })[];
  vaultCents: number;
  decorations: string[];
}

export interface WeeklyReviewView {
  id: Id<"weeklyReviews"> | null;
  weekStart: string;
  status: "open" | "done" | "not_started";
  isReviewDay: boolean;
  steps: {
    transfersConfirmed: boolean;
    balancesUpdated: boolean;
    bestiarySeen: boolean;
    chestOpened: boolean;
  };
  pendingTransfers: PotMovementView[];
  reward: RewardView | null;
  pendingChests: {
    reviewId: Id<"weeklyReviews">;
    weekStart: string;
  }[];
}

export type ReviewStep = "transfers" | "balances" | "bestiary";

export interface ChestResult {
  reward: RewardView;
  reviewDone: boolean;
  xpAwarded: number;
}

export interface RewardsView {
  inventory: RewardView[];
  scrolls: RewardView[];
  funBudgetLeftCents: number;
}

export interface RewardView {
  id: Id<"rewards">;
  kind: RewardKind;
  name: string;
  description: string | null;
  maxCents: number | null;
  usedAt: number | null;
  createdAt: number;
}

export interface BestiaryEntry {
  trigger: WishTrigger;
  creature: string;
  commonHour: number | null;
  total: number;
  heldCount: number;
  givenUpCount: number;
  boughtCount: number;
  savedCents: number;
  lastSeenAt: number | null;
}

export interface BestiaryView {
  weekStart: string;
  scope: "season" | "all";
  entries: BestiaryEntry[];
  weekEntries: BestiaryEntry[];
  villain: {
    trigger: WishTrigger;
    creature: string;
    total: number;
  } | null;
}

export interface SeasonView {
  id: Id<"seasons">;
  number: number;
  title: string;
  boss: string;
  status: "active" | "finished";
  startsAt: number;
  endsAt: number;
  chapters: {
    title: string;
    text: string;
    unlockedAt: number | null;
  }[];
  items: {
    name: string;
    description: string | null;
  }[];
  chronicle: {
    at: number;
    text: string;
  }[];
  rewards: RewardView[];
}

export interface PatrimonioSettingsView {
  funBudgetCents: number;
  scrollMaxCents: number;
  reserveMonths: number;
  essentialMonthlyCents: number;
  avgMonthlySpendCents: number;
  reserveBasis: "essential" | "average";
  reserveTargetCents: number;
}
