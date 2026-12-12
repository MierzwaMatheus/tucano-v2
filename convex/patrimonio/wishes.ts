import { ConvexError, v, type Infer } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { requireUserId } from "../lib/ownership";
import { TIME_ZONE, asToolError, parseDate, pickOne, toCents, toReais } from "../lib/mcpHelpers";
import {
  minTransferCents,
  nextPotInQueue,
  releaseAtFor,
  validateTransfer,
  waitTierFor,
} from "../lib/patrimonio";
import { addTransactionForUser } from "../transactions";
import { awardXp, confirmPotMovement } from "./core";
import type { RewardView, WishView } from "./types";

const LIST_LIMIT = 200;
const RESOLVED_LIMIT = 20;
const DUE_SCAN_LIMIT = 1000;

export const vTrigger = v.union(
  v.literal("tedio"),
  v.literal("estresse"),
  v.literal("anuncio"),
  v.literal("outro"),
);
export const vDecision = v.union(v.literal("buy"), v.literal("give_up"), v.literal("scroll"));
const vInternalDecision = v.union(v.literal("buy"), v.literal("give_up"));

export type Decision = Infer<typeof vDecision>;

export interface AddWishInput {
  name: string;
  amountCents: number;
  trigger: Infer<typeof vTrigger>;
  triggerNote?: string;
}

export interface DecisionResult {
  wishName: string;
  status: Doc<"wishes">["status"];
  transactionId?: Id<"transactions">;
  movementId?: Id<"potMovements">;
  suggestedCents?: number;
  minCents?: number;
  potName?: string;
  warning?: string;
  message: string;
}

export interface TransferResult {
  movementId: Id<"potMovements">;
  amountCents: number;
  potId: Id<"savingsPots">;
  potName: string;
  balanceCents: number;
  goalCompleted: boolean;
  xpAwarded: number;
}

export interface PendingTransferView {
  id: Id<"potMovements">;
  amountCents: number;
  suggestedCents: number;
  minCents: number;
  wishId: Id<"wishes"> | null;
  wishName: string | null;
  potId: Id<"savingsPots">;
  potName: string;
  createdAt: number;
}

export interface TransferTargetView {
  id: Id<"savingsPots">;
  name: string;
  kind: Doc<"savingsPots">["kind"];
  isNextInQueue: boolean;
}

export function wishView(wish: Doc<"wishes">, nowMs: number): WishView {
  return {
    id: wish._id,
    name: wish.name,
    amountCents: wish.amountCents,
    trigger: wish.trigger,
    triggerNote: wish.triggerNote ?? null,
    tier: wish.tier,
    status: wish.status,
    createdAt: wish.createdAt,
    releaseAt: wish.releaseAt,
    remainingMs: wish.status === "waiting" ? Math.max(0, wish.releaseAt - nowMs) : 0,
    resolvedAt: wish.resolvedAt ?? null,
    suggestedTransferCents: wish.amountCents,
    minTransferCents: minTransferCents(wish.amountCents),
    transferredCents: wish.transferredCents ?? null,
    potId: wish.potId ?? null,
  };
}

function rewardView(reward: Doc<"rewards">): RewardView {
  return {
    id: reward._id,
    kind: reward.kind,
    name: reward.name,
    description: reward.description ?? null,
    maxCents: reward.maxCents ?? null,
    usedAt: reward.usedAt ?? null,
    createdAt: reward.createdAt,
  };
}

async function wishesByStatus(
  ctx: QueryCtx,
  userId: Id<"users">,
  status: Doc<"wishes">["status"],
  limit = LIST_LIMIT,
) {
  return await ctx.db
    .query("wishes")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", status))
    .order("desc")
    .take(limit);
}

export async function unusedScrolls(ctx: QueryCtx, userId: Id<"users">) {
  const scrolls = await ctx.db
    .query("rewards")
    .withIndex("by_user_kind", (q) => q.eq("userId", userId).eq("kind", "scroll"))
    .take(LIST_LIMIT);
  return scrolls.filter((r) => r.usedAt === undefined);
}

export async function userWishes(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db
    .query("wishes")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .take(LIST_LIMIT);
}

export async function userPots(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db
    .query("savingsPots")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(LIST_LIMIT);
}

function canReceive(pot: Doc<"savingsPots">): boolean {
  return pot.status === "active" || pot.status === "queued";
}

export async function addWishForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  input: AddWishInput,
  nowMs = Date.now(),
): Promise<WishView> {
  const name = input.name.trim();
  if (!name) throw new ConvexError("Diga o nome da vontade.");
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) {
    throw new ConvexError("O valor precisa ser maior que zero.");
  }
  const { tier } = waitTierFor(input.amountCents);
  const note = input.triggerNote?.trim();
  const id = await ctx.db.insert("wishes", {
    userId,
    name,
    amountCents: input.amountCents,
    trigger: input.trigger,
    ...(note ? { triggerNote: note } : {}),
    tier,
    status: "waiting",
    releaseAt: releaseAtFor(input.amountCents, nowMs),
    createdAt: nowMs,
  });
  await awardXp(ctx, userId, "wish_registered", `wish:${id}:registered`);
  const wish = await ctx.db.get(id);
  if (!wish) throw new ConvexError("Vontade não encontrada.");
  return wishView(wish, nowMs);
}

export async function listWishesForUser(ctx: QueryCtx, userId: Id<"users">, nowMs = Date.now()) {
  const [waiting, due, bought, givenUp, scroll, scrolls] = await Promise.all([
    wishesByStatus(ctx, userId, "waiting"),
    wishesByStatus(ctx, userId, "due"),
    wishesByStatus(ctx, userId, "bought", RESOLVED_LIMIT),
    wishesByStatus(ctx, userId, "given_up", RESOLVED_LIMIT),
    wishesByStatus(ctx, userId, "scroll", RESOLVED_LIMIT),
    unusedScrolls(ctx, userId),
  ]);
  const ripe = waiting.filter((w) => w.releaseAt <= nowMs);
  const stillWaiting = waiting.filter((w) => w.releaseAt > nowMs);
  return {
    waiting: stillWaiting
      .sort((a, b) => a.releaseAt - b.releaseAt)
      .map((w) => wishView(w, nowMs)),
    due: [...due, ...ripe]
      .sort((a, b) => a.releaseAt - b.releaseAt)
      .map((w) => ({ ...wishView(w, nowMs), status: "due" as const })),
    resolved: [...bought, ...givenUp, ...scroll]
      .sort((a, b) => (b.resolvedAt ?? 0) - (a.resolvedAt ?? 0))
      .slice(0, RESOLVED_LIMIT)
      .map((w) => wishView(w, nowMs)),
    scrolls: scrolls.map(rewardView),
  };
}

async function ownedWish(ctx: QueryCtx, userId: Id<"users">, wishId: Id<"wishes">) {
  const wish = await ctx.db.get(wishId);
  if (!wish || wish.userId !== userId) throw new ConvexError("Vontade não encontrada.");
  return wish;
}

function isDue(wish: Doc<"wishes">, nowMs: number): boolean {
  return wish.status === "due" || (wish.status === "waiting" && wish.releaseAt <= nowMs);
}

function isOpen(wish: Doc<"wishes">): boolean {
  return wish.status === "waiting" || wish.status === "due";
}

async function launchExpense(ctx: MutationCtx, userId: Id<"users">, wish: Doc<"wishes">) {
  const id = await addTransactionForUser(ctx, userId, {
    type: "expense",
    name: wish.name,
    amountCents: wish.amountCents,
    date: parseDate(undefined).ms,
    status: "paid",
    isCredit: false,
    isRecurring: false,
    includeInStats: true,
  });
  return id as Id<"transactions">;
}

async function pickScroll(
  ctx: MutationCtx,
  userId: Id<"users">,
  wish: Doc<"wishes">,
  scrollRewardId: Id<"rewards"> | undefined,
) {
  if (scrollRewardId) {
    const reward = await ctx.db.get(scrollRewardId);
    if (!reward || reward.userId !== userId || reward.kind !== "scroll") {
      throw new ConvexError("Pergaminho não encontrado.");
    }
    if (reward.usedAt !== undefined) throw new ConvexError("Esse pergaminho já foi usado.");
    if ((reward.maxCents ?? 0) < wish.amountCents) {
      throw new ConvexError("Esse pergaminho não cobre o valor dessa vontade.");
    }
    return reward;
  }
  const fitting = (await unusedScrolls(ctx, userId))
    .filter((r) => (r.maxCents ?? 0) >= wish.amountCents)
    .sort((a, b) => (a.maxCents ?? 0) - (b.maxCents ?? 0));
  if (!fitting[0]) throw new ConvexError("Nenhum pergaminho cobre o valor dessa vontade.");
  return fitting[0];
}

export async function decideWishCore(
  ctx: MutationCtx,
  userId: Id<"users">,
  wishId: Id<"wishes">,
  decision: Decision,
  scrollRewardId?: Id<"rewards">,
  nowMs = Date.now(),
): Promise<DecisionResult> {
  const wish = await ownedWish(ctx, userId, wishId);
  if (!isOpen(wish)) throw new ConvexError("Essa vontade já foi resolvida.");

  if (decision === "scroll") {
    const reward = await pickScroll(ctx, userId, wish, scrollRewardId);
    const transactionId = await launchExpense(ctx, userId, wish);
    await ctx.db.patch(reward._id, { usedAt: nowMs, wishId: wish._id });
    await ctx.db.patch(wish._id, {
      status: "scroll",
      resolvedAt: nowMs,
      rewardId: reward._id,
      transactionId,
    });
    return {
      wishName: wish.name,
      status: "scroll",
      transactionId,
      message: `Pergaminho usado. ${wish.name} está liberada e lançada como despesa.`,
    };
  }

  if (!isDue(wish, nowMs)) {
    throw new ConvexError("Essa vontade ainda está na sala de espera.");
  }

  if (decision === "buy") {
    const transactionId = await launchExpense(ctx, userId, wish);
    await ctx.db.patch(wish._id, { status: "bought", resolvedAt: nowMs, transactionId });
    return {
      wishName: wish.name,
      status: "bought",
      transactionId,
      message: `Combinado. ${wish.name} foi lançada como despesa paga hoje.`,
    };
  }

  await ctx.db.patch(wish._id, { status: "given_up", resolvedAt: nowMs });
  await awardXp(ctx, userId, "wish_held", `wish:${wish._id}:held`);
  const pot = nextPotInQueue(await userPots(ctx, userId));
  const minCents = minTransferCents(wish.amountCents);
  if (!pot) {
    return {
      wishName: wish.name,
      status: "given_up",
      warning: "Crie a reserva de emergência para guardar esse valor.",
      message: `Você segurou ${wish.name}. Crie a reserva de emergência para guardar esse valor.`,
    };
  }
  const movementId = await ctx.db.insert("potMovements", {
    userId,
    potId: pot._id,
    type: "deposit",
    amountCents: wish.amountCents,
    status: "suggested",
    source: "wish",
    wishId: wish._id,
    createdAt: nowMs,
  });
  return {
    wishName: wish.name,
    status: "given_up",
    movementId,
    suggestedCents: wish.amountCents,
    minCents,
    potName: pot.name,
    message: `Você segurou ${wish.name}. Transfira para ${pot.name} e confirme aqui.`,
  };
}

async function suggestedMovement(
  ctx: QueryCtx,
  userId: Id<"users">,
  movementId: Id<"potMovements">,
) {
  const movement = await ctx.db.get(movementId);
  if (!movement || movement.userId !== userId) throw new ConvexError("Transferência não encontrada.");
  if (movement.status !== "suggested") throw new ConvexError("Essa transferência já foi resolvida.");
  return movement;
}

async function suggestedCentsOf(ctx: QueryCtx, movement: Doc<"potMovements">) {
  if (!movement.wishId) return movement.amountCents;
  const wish = await ctx.db.get(movement.wishId);
  return wish?.amountCents ?? movement.amountCents;
}

export async function confirmTransferCore(
  ctx: MutationCtx,
  userId: Id<"users">,
  movementId: Id<"potMovements">,
  amountCents: number,
  nowMs = Date.now(),
): Promise<TransferResult> {
  const movement = await suggestedMovement(ctx, userId, movementId);
  const check = validateTransfer(amountCents, await suggestedCentsOf(ctx, movement));
  if (!check.valid) {
    if (check.reason === "below_minimum") {
      throw new ConvexError(`O mínimo para essa transferência é ${(check.minCents / 100).toFixed(2).replace(".", ",")} reais.`);
    }
    throw new ConvexError("Valor inválido.");
  }
  await ctx.db.patch(movementId, { amountCents });
  const applied = await confirmPotMovement(ctx, userId, movementId, nowMs);
  const xp = await awardXp(ctx, userId, "transfer_confirmed", `transfer:${movementId}`);
  if (movement.wishId) {
    await ctx.db.patch(movement.wishId, { transferredCents: amountCents, potId: applied.potId });
  }
  const pot = await ctx.db.get(applied.potId);
  return {
    movementId,
    amountCents,
    potId: applied.potId,
    potName: pot?.name ?? "",
    balanceCents: applied.balanceCents,
    goalCompleted: applied.completed,
    xpAwarded: xp.awarded,
  };
}

export async function redirectTransferCore(
  ctx: MutationCtx,
  userId: Id<"users">,
  movementId: Id<"potMovements">,
  potId: Id<"savingsPots">,
) {
  await suggestedMovement(ctx, userId, movementId);
  const pot = await ctx.db.get(potId);
  if (!pot || pot.userId !== userId) throw new ConvexError("Pote não encontrado.");
  if (!canReceive(pot)) throw new ConvexError("Esse pote não recebe mais depósitos.");
  await ctx.db.patch(movementId, { potId });
  return { movementId, potId, potName: pot.name };
}

export async function listPendingTransfersForUser(ctx: QueryCtx, userId: Id<"users">) {
  const [movements, pots] = await Promise.all([
    ctx.db
      .query("potMovements")
      .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "suggested"))
      .take(LIST_LIMIT),
    userPots(ctx, userId),
  ]);
  const potName = new Map(pots.map((p) => [p._id, p.name]));
  const transfers: PendingTransferView[] = [];
  for (const m of movements.filter((mv) => mv.type === "deposit")) {
    const wish = m.wishId ? await ctx.db.get(m.wishId) : null;
    const suggestedCents = wish?.amountCents ?? m.amountCents;
    transfers.push({
      id: m._id,
      amountCents: m.amountCents,
      suggestedCents,
      minCents: minTransferCents(suggestedCents),
      wishId: m.wishId ?? null,
      wishName: wish?.name ?? null,
      potId: m.potId,
      potName: potName.get(m.potId) ?? "",
      createdAt: m.createdAt,
    });
  }
  const next = nextPotInQueue(pots);
  const targets: TransferTargetView[] = pots.filter(canReceive).map((p) => ({
    id: p._id,
    name: p.name,
    kind: p.kind,
    isNextInQueue: next?._id === p._id,
  }));
  return { transfers: transfers.sort((a, b) => a.createdAt - b.createdAt), pots: targets };
}

export const addWish = mutation({
  args: {
    name: v.string(),
    amountCents: v.number(),
    trigger: vTrigger,
    triggerNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => await addWishForUser(ctx, await requireUserId(ctx), args),
});

export const listWishes = query({
  args: {},
  handler: async (ctx) => await listWishesForUser(ctx, await requireUserId(ctx)),
});

export const decideWish = mutation({
  args: {
    wishId: v.id("wishes"),
    decision: vDecision,
    scrollRewardId: v.optional(v.id("rewards")),
  },
  handler: async (ctx, args) =>
    await decideWishCore(ctx, await requireUserId(ctx), args.wishId, args.decision, args.scrollRewardId),
});

export const confirmTransfer = mutation({
  args: { movementId: v.id("potMovements"), amountCents: v.number() },
  handler: async (ctx, args) =>
    await confirmTransferCore(ctx, await requireUserId(ctx), args.movementId, args.amountCents),
});

export const redirectTransfer = mutation({
  args: { movementId: v.id("potMovements"), potId: v.id("savingsPots") },
  handler: async (ctx, args) =>
    await redirectTransferCore(ctx, await requireUserId(ctx), args.movementId, args.potId),
});

export const listPendingTransfers = query({
  args: {},
  handler: async (ctx) => await listPendingTransfersForUser(ctx, await requireUserId(ctx)),
});

export const markDueWishes = internalMutation({
  args: { nowMs: v.number() },
  handler: async (ctx, { nowMs }) => {
    const ripe = await ctx.db
      .query("wishes")
      .withIndex("by_status_release", (q) => q.eq("status", "waiting").lte("releaseAt", nowMs))
      .take(DUE_SCAN_LIMIT);
    for (const wish of ripe) await ctx.db.patch(wish._id, { status: "due" });
    const due = await ctx.db
      .query("wishes")
      .withIndex("by_status_release", (q) => q.eq("status", "due"))
      .take(DUE_SCAN_LIMIT);
    const byUser = new Map<Id<"users">, Doc<"wishes">[]>();
    for (const wish of due) byUser.set(wish.userId, [...(byUser.get(wish.userId) ?? []), wish]);
    return [...byUser.entries()].map(([userId, wishes]) => ({
      userId,
      wishes: wishes.map((w) => ({
        id: w._id,
        name: w.name,
        amountCents: w.amountCents,
        trigger: w.trigger,
        createdAt: w.createdAt,
      })),
    }));
  },
});

export const decideWishForUser = internalMutation({
  args: { userId: v.id("users"), wishId: v.id("wishes"), decision: vInternalDecision },
  handler: async (ctx, args) => {
    const r = await decideWishCore(ctx, args.userId, args.wishId, args.decision);
    return {
      wishName: r.wishName,
      ...(r.movementId ? { movementId: r.movementId } : {}),
      ...(r.suggestedCents !== undefined ? { suggestedCents: r.suggestedCents } : {}),
      ...(r.minCents !== undefined ? { minCents: r.minCents } : {}),
      ...(r.potName ? { potName: r.potName } : {}),
      ...(r.warning ? { warning: r.warning } : {}),
    };
  },
});

export const confirmTransferForUser = internalMutation({
  args: { userId: v.id("users"), movementId: v.id("potMovements"), amountCents: v.number() },
  handler: async (ctx, args) =>
    await confirmTransferCore(ctx, args.userId, args.movementId, args.amountCents),
});

export const listDueWishesForUser = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) => (await listWishesForUser(ctx, userId)).due,
});

function formatLocal(ms: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}`;
}

function wishForAgent(w: WishView) {
  return {
    id: w.id,
    name: w.name,
    amount: toReais(w.amountCents),
    trigger: w.trigger,
    ...(w.triggerNote ? { note: w.triggerNote } : {}),
    status: w.status,
    releaseAt: formatLocal(w.releaseAt),
    remainingHours: Math.ceil(w.remainingMs / 3600000),
    suggestedTransfer: toReais(w.suggestedTransferCents),
    minTransfer: toReais(w.minTransferCents),
    ...(w.transferredCents !== null ? { transferred: toReais(w.transferredCents) } : {}),
  };
}

const userIdArg = v.id("users");

export const mcpAddWish = internalMutation({
  args: {
    userId: userIdArg,
    name: v.string(),
    amount: v.number(),
    trigger: vTrigger,
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const amountCents = toCents(args.amount);
      const wish = await addWishForUser(ctx, args.userId, {
        name: args.name,
        amountCents,
        trigger: args.trigger,
        triggerNote: args.note,
      });
      return {
        ...wishForAgent(wish),
        waitHours: waitTierFor(amountCents).hours,
        message: `${wish.name} entrou na sala de espera até ${formatLocal(wish.releaseAt)}.`,
      };
    }),
});

export const mcpListWishes = internalQuery({
  args: { userId: userIdArg },
  handler: async (ctx, { userId }) => {
    const r = await listWishesForUser(ctx, userId);
    return {
      waiting: r.waiting.map(wishForAgent),
      due: r.due.map(wishForAgent),
      resolved: r.resolved.map(wishForAgent),
      scrolls: r.scrolls.map((s) => ({
        id: s.id,
        name: s.name,
        max: s.maxCents === null ? null : toReais(s.maxCents),
      })),
    };
  },
});

export const mcpDecideWish = internalMutation({
  args: {
    userId: userIdArg,
    wish: v.string(),
    decision: vDecision,
    scroll: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const open = (await userWishes(ctx, args.userId)).filter(isOpen);
      const wish = pickOne(open, args.wish, "Vontade", (w) => w.name);
      const scroll = args.scroll
        ? pickOne(await unusedScrolls(ctx, args.userId), args.scroll, "Pergaminho", (r) => r.name)
        : null;
      const r = await decideWishCore(ctx, args.userId, wish._id, args.decision, scroll?._id);
      return {
        wish: r.wishName,
        status: r.status,
        message: r.message,
        ...(r.warning ? { warning: r.warning } : {}),
        ...(r.movementId
          ? {
              transfer: {
                id: r.movementId,
                suggested: toReais(r.suggestedCents ?? 0),
                minimum: toReais(r.minCents ?? 0),
                pot: r.potName,
              },
            }
          : {}),
      };
    }),
});

async function resolveTransfer(ctx: QueryCtx, userId: Id<"users">, ref: string) {
  const { transfers } = await listPendingTransfersForUser(ctx, userId);
  return pickOne(
    transfers.map((t) => ({ ...t, _id: t.id as string })),
    ref,
    "Transferência",
    (t) => t.wishName ?? t.potName,
  );
}

export const mcpConfirmTransfer = internalMutation({
  args: { userId: userIdArg, transfer: v.string(), amount: v.optional(v.number()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const pending = await resolveTransfer(ctx, args.userId, args.transfer);
      const amountCents =
        args.amount === undefined ? pending.suggestedCents : toCents(args.amount);
      const r = await confirmTransferCore(ctx, args.userId, pending.id, amountCents);
      return {
        id: r.movementId,
        amount: toReais(r.amountCents),
        pot: r.potName,
        potBalance: toReais(r.balanceCents),
        goalCompleted: r.goalCompleted,
        xp: r.xpAwarded,
      };
    }),
});

export const mcpRedirectTransfer = internalMutation({
  args: { userId: userIdArg, transfer: v.string(), pot: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const pending = await resolveTransfer(ctx, args.userId, args.transfer);
      const pots = (await userPots(ctx, args.userId)).filter(canReceive);
      const pot = pickOne(pots, args.pot, "Pote", (p) => p.name);
      const r = await redirectTransferCore(ctx, args.userId, pending.id, pot._id);
      return { id: r.movementId, pot: r.potName };
    }),
});

export const mcpListPendingTransfers = internalQuery({
  args: { userId: userIdArg },
  handler: async (ctx, { userId }) => {
    const r = await listPendingTransfersForUser(ctx, userId);
    return {
      transfers: r.transfers.map((t) => ({
        id: t.id,
        wish: t.wishName,
        pot: t.potName,
        suggested: toReais(t.suggestedCents),
        minimum: toReais(t.minCents),
      })),
      pots: r.pots.map((p) => ({ id: p.id, name: p.name, kind: p.kind, next: p.isNextInQueue })),
    };
  },
});
