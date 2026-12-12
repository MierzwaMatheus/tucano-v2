import { TIME_ZONE } from "./mcpHelpers";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type WaitTier = "small" | "medium" | "large";

export interface WaitTierInfo {
  tier: WaitTier;
  hours: number;
}

const SMALL_LIMIT_CENTS = 10000;
const MEDIUM_LIMIT_CENTS = 50000;

export function waitTierFor(amountCents: number): WaitTierInfo {
  if (!(amountCents > 0)) throw new Error("O valor precisa ser maior que zero.");
  if (amountCents <= SMALL_LIMIT_CENTS) return { tier: "small", hours: 24 };
  if (amountCents <= MEDIUM_LIMIT_CENTS) return { tier: "medium", hours: 72 };
  return { tier: "large", hours: 168 };
}

export function releaseAtFor(amountCents: number, nowMs: number): number {
  return nowMs + waitTierFor(amountCents).hours * HOUR_MS;
}

export const DEFAULT_RESERVE_MONTHS = 6;

export function reserveTargetCents(
  avgMonthlySpendCents: number,
  months = DEFAULT_RESERVE_MONTHS,
): number {
  if (!Number.isFinite(avgMonthlySpendCents) || avgMonthlySpendCents <= 0) return 0;
  return Math.round(avgMonthlySpendCents * months);
}

export interface QueuePot {
  kind: "emergency" | "goal";
  status: "active" | "queued" | "completed" | "archived";
  balanceCents: number;
  targetCents: number;
}

export function nextPotInQueue<T extends QueuePot>(pots: T[]): T | null {
  const reserve = pots.find((p) => p.kind === "emergency" && p.status === "active");
  if (reserve && reserve.balanceCents < reserve.targetCents) return reserve;
  return pots.find((p) => p.kind === "goal" && p.status === "active") ?? null;
}

export const MIN_TRANSFER_RATIO = 0.1;

export function minTransferCents(amountCents: number): number {
  return Math.ceil(amountCents * MIN_TRANSFER_RATIO);
}

export type TransferRejection = "not_positive" | "not_integer" | "below_minimum";

export interface TransferCheck {
  valid: boolean;
  minCents: number;
  reason?: TransferRejection;
}

export function validateTransfer(amountCents: number, suggestedCents: number): TransferCheck {
  const minCents = minTransferCents(suggestedCents);
  if (!(amountCents > 0)) return { valid: false, minCents, reason: "not_positive" };
  if (!Number.isInteger(amountCents)) return { valid: false, minCents, reason: "not_integer" };
  if (amountCents < minCents) return { valid: false, minCents, reason: "below_minimum" };
  return { valid: true, minCents };
}

export const XP_TABLE = {
  wish_registered: 5,
  wish_held: 20,
  wish_given_up: 30,
  transfer_confirmed: 25,
  balances_updated: 10,
  review_done: 40,
  chest_opened: 10,
  goal_completed: 100,
  reserve_completed: 150,
} as const;

export type XpAction = keyof typeof XP_TABLE;

export function xpFor(action: XpAction): number {
  return XP_TABLE[action];
}

export function addXp(currentXp: number, delta: number): number {
  return Math.max(0, currentXp) + Math.max(0, delta);
}

const LEVEL_STEP_XP = 50;

function levelStartXp(level: number): number {
  return LEVEL_STEP_XP * level * (level - 1);
}

export interface LevelInfo {
  level: number;
  xp: number;
  levelStartXp: number;
  nextLevelXp: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
}

export function levelFor(rawXp: number): LevelInfo {
  const xp = Math.max(0, Math.floor(rawXp));
  let level = 1;
  while (levelStartXp(level + 1) <= xp) level++;
  const start = levelStartXp(level);
  const next = levelStartXp(level + 1);
  return {
    level,
    xp,
    levelStartXp: start,
    nextLevelXp: next,
    xpIntoLevel: xp - start,
    xpForNextLevel: next - start,
  };
}

export interface FortressGoalInput {
  id: string;
  balanceCents: number;
  targetCents: number;
}

export interface FortressInput {
  reserveBalance: number;
  reserveTarget: number;
  goals: FortressGoalInput[];
  prevBuiltMax?: { reservePct: number; goals: Record<string, number> };
}

export interface FortressPart {
  builtPct: number;
  currentPct: number;
}

export interface FortressState {
  reserve: FortressPart;
  goals: (FortressPart & { id: string })[];
  vaultCents: number;
}

function percentOf(balanceCents: number, targetCents: number): number {
  if (targetCents <= 0) return 0;
  return Math.min(100, Math.max(0, Math.floor((balanceCents * 100) / targetCents)));
}

function part(balanceCents: number, targetCents: number, prevBuilt = 0): FortressPart {
  const currentPct = percentOf(balanceCents, targetCents);
  return { builtPct: Math.max(currentPct, Math.min(100, prevBuilt)), currentPct };
}

export function fortressState(input: FortressInput): FortressState {
  const prev = input.prevBuiltMax;
  return {
    reserve: part(input.reserveBalance, input.reserveTarget, prev?.reservePct),
    goals: input.goals.map((g) => ({
      id: g.id,
      ...part(g.balanceCents, g.targetCents, prev?.goals[g.id]),
    })),
    vaultCents:
      Math.max(0, input.reserveBalance) +
      input.goals.reduce((sum, g) => sum + Math.max(0, g.balanceCents), 0),
  };
}

export interface NetWorthInput {
  pots: number;
  investments: number;
  checking: number;
  openInvoices: number;
  futureInstallments: number;
  loans: number;
}

export interface NetWorthTotals {
  assets: number;
  debts: number;
  net: number;
}

export function netWorth(input: NetWorthInput): NetWorthTotals {
  const assets = input.pots + input.investments + input.checking;
  const debts = input.openInvoices + input.futureInstallments + input.loans;
  return { assets, debts, net: assets - debts };
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export function weekStartFor(nowMs: number): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    weekday: "short",
  }).formatToParts(new Date(nowMs));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const localDay = Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day")));
  const sunday = new Date(localDay - WEEKDAY_INDEX[get("weekday")] * DAY_MS);
  return sunday.toISOString().slice(0, 10);
}
