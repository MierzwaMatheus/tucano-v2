import { v, ObjectType } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { findRenewal, Renewal } from "./transactions";
import { getOwned, requireUserId } from "./lib/ownership";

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
  return await ctx.db.insert("creditCards", {
    userId,
    name: args.name,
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
  creditLimitCents: v.optional(v.number()),
};

export async function updateCardForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof updateCardArgs>,
) {
  await getOwned(ctx.db, args.id, userId, "Cartão não encontrado");
  const { id, ...rest } = args;
  await ctx.db.patch(id, rest);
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
}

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
    .filter((q) => q.eq(q.field("status"), "pending"))
    .collect();

  const own = items.filter((t) => t.userId === userId);
  await Promise.all(own.map((t) => ctx.db.patch(t._id, { status: "paid" })));

  const renewals: Renewal[] = [];
  for (const t of own) {
    const renewal = await findRenewal(ctx.db, { ...t, status: "paid" });
    if (renewal) renewals.push(renewal);
  }
  return { count: own.length, renewals };
}

export const payFatura = mutation({
  args: invoiceArgs,
  handler: async (ctx, args) =>
    await payInvoiceForUser(ctx, await requireUserId(ctx), args),
});
