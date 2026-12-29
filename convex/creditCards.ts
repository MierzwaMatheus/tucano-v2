import { ConvexError, v, ObjectType } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { findRenewal, Renewal } from "./transactions";
import { getOwned, requireUserId } from "./lib/ownership";
import {
  getCardSummaryForUser,
  payInvoiceArgs,
  payInvoiceWithAmountForUser,
} from "./invoices";

function checkCardFields(args: {
  name?: string;
  closingDay?: number;
  paymentDay?: number;
  creditLimitCents?: number | null;
}): void {
  if (args.name !== undefined && !args.name.trim())
    throw new ConvexError("Informe o nome do cartão.");
  for (const [label, day] of [
    ["fechamento", args.closingDay],
    ["vencimento", args.paymentDay],
  ] as const)
    if (day !== undefined && (!Number.isInteger(day) || day < 1 || day > 31))
      throw new ConvexError(`O dia de ${label} precisa ser de 1 a 31.`);
  const limit = args.creditLimitCents;
  if (typeof limit === "number" && (!Number.isInteger(limit) || limit <= 0))
    throw new ConvexError("O limite precisa ser maior que zero.");
}

export async function listCardsForUser(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db
    .query("creditCards")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .filter((q) => q.eq(q.field("isEnabled"), true))
    .collect();
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listCardsForUser(ctx, userId);
  },
});

export const createCardArgs = {
  name: v.string(),
  closingDay: v.number(),
  paymentDay: v.number(),
  color: v.optional(v.string()),
  creditLimitCents: v.optional(v.number()),
};

export async function createCardForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof createCardArgs>,
) {
  checkCardFields(args);
  return await ctx.db.insert("creditCards", {
    userId,
    name: args.name.trim(),
    closingDay: args.closingDay,
    paymentDay: args.paymentDay,
    color: args.color,
    creditLimitCents: args.creditLimitCents,
    isEnabled: true,
    createdAt: Date.now(),
  });
}

export const create = mutation({
  args: createCardArgs,
  handler: async (ctx, args) =>
    await createCardForUser(ctx, await requireUserId(ctx), args),
});

export const updateCardArgs = {
  id: v.id("creditCards"),
  name: v.optional(v.string()),
  closingDay: v.optional(v.number()),
  paymentDay: v.optional(v.number()),
  color: v.optional(v.string()),
  creditLimitCents: v.optional(v.union(v.number(), v.null())),
};

export async function updateCardForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof updateCardArgs>,
) {
  await getOwned(ctx.db, args.id, userId, "Cartão não encontrado");
  checkCardFields(args);
  const patch: Partial<Doc<"creditCards">> = {};
  if (args.name !== undefined) patch.name = args.name.trim();
  if (args.closingDay !== undefined) patch.closingDay = args.closingDay;
  if (args.paymentDay !== undefined) patch.paymentDay = args.paymentDay;
  if (args.color !== undefined) patch.color = args.color;
  if (args.creditLimitCents !== undefined)
    patch.creditLimitCents = args.creditLimitCents ?? undefined;
  await ctx.db.patch(args.id, patch);
}

export const update = mutation({
  args: updateCardArgs,
  handler: async (ctx, args) =>
    await updateCardForUser(ctx, await requireUserId(ctx), args),
});

export async function disableCardForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"creditCards"> },
) {
  await getOwned(ctx.db, args.id, userId, "Cartão não encontrado");
  await ctx.db.patch(args.id, { isEnabled: false });
  const { owedCents } = await getCardSummaryForUser(ctx, userId, {
    cardId: args.id,
  });
  return { owedCents };
}

export async function enableCardForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"creditCards"> },
) {
  await getOwned(ctx.db, args.id, userId, "Cartão não encontrado");
  await ctx.db.patch(args.id, { isEnabled: true });
}

export const enable = mutation({
  args: { id: v.id("creditCards") },
  handler: async (ctx, args) =>
    await enableCardForUser(ctx, await requireUserId(ctx), args),
});

export const disable = mutation({
  args: { id: v.id("creditCards") },
  handler: async (ctx, args) =>
    await disableCardForUser(ctx, await requireUserId(ctx), args),
});

const invoiceArgs = {
  cardId: v.id("creditCards"),
  month: v.number(),
  year: v.number(),
};
type InvoiceArgs = ObjectType<typeof invoiceArgs>;

export async function listInvoiceForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: InvoiceArgs,
) {
  const items = await ctx.db
    .query("transactions")
    .withIndex("by_card_period", (q) =>
      q
        .eq("creditCardId", args.cardId)
        .eq("competenceYear", args.year)
        .eq("competenceMonth", args.month),
    )
    .collect();
  return items.filter((t) => t.userId === userId);
}

export const listFatura = query({
  args: invoiceArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listInvoiceForUser(ctx, userId, args);
  },
});

export async function payInvoiceForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof payInvoiceArgs>,
) {
  const { settledItems, ...payment } = await payInvoiceWithAmountForUser(
    ctx,
    userId,
    args,
  );

  const renewals: Renewal[] = [];
  for (const t of settledItems) {
    const renewal = await findRenewal(ctx.db, { ...t, status: "paid" });
    if (renewal) renewals.push(renewal);
  }
  return { ...payment, renewals };
}

export const payFatura = mutation({
  args: payInvoiceArgs,
  handler: async (ctx, args) =>
    await payInvoiceForUser(ctx, await requireUserId(ctx), args),
});
