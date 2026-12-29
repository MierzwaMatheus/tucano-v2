import { v, ObjectType } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { getOwned, requireUserId } from "./lib/ownership";
import { addTransactionForUser } from "./transactions";

export async function listShoppingListsForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
) {
  return await ctx.db
    .query("shoppingLists")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .order("desc")
    .collect();
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listShoppingListsForUser(ctx, userId);
  },
});

export async function getListWithItemsForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: { listId: Id<"shoppingLists"> },
) {
  const list = await ctx.db.get(args.listId);
  if (!list || list.userId !== userId) return null;

  const items = await ctx.db
    .query("shoppingItems")
    .withIndex("by_list", (q) => q.eq("listId", args.listId))
    .collect();

  const itemsWithCategory = await Promise.all(
    items.map(async (item) => ({
      ...item,
      category: item.categoryId ? await ctx.db.get(item.categoryId) : null,
    })),
  );

  return { ...list, items: itemsWithCategory };
}

export const getWithItems = query({
  args: { listId: v.id("shoppingLists") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return await getListWithItemsForUser(ctx, userId, args);
  },
});

export const createListArgs = {
  name: v.string(),
  month: v.number(),
  year: v.number(),
  budgetCents: v.number(),
};

export async function createListForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof createListArgs>,
) {
  return await ctx.db.insert("shoppingLists", {
    userId,
    name: args.name,
    month: args.month,
    year: args.year,
    budgetCents: args.budgetCents,
    totalCents: 0,
    status: "active",
    createdAt: Date.now(),
  });
}

export const create = mutation({
  args: createListArgs,
  handler: async (ctx, args) =>
    await createListForUser(ctx, await requireUserId(ctx), args),
});

export const updateListArgs = {
  id: v.id("shoppingLists"),
  name: v.optional(v.string()),
  budgetCents: v.optional(v.number()),
};

export async function updateListForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof updateListArgs>,
) {
  await getOwned(ctx.db, args.id, userId, "Lista não encontrada");
  const { id, ...rest } = args;
  await ctx.db.patch(id, rest);
}

export const update = mutation({
  args: updateListArgs,
  handler: async (ctx, args) =>
    await updateListForUser(ctx, await requireUserId(ctx), args),
});

export async function removeListForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"shoppingLists"> },
) {
  await getOwned(ctx.db, args.id, userId, "Lista não encontrada");

  const items = await ctx.db
    .query("shoppingItems")
    .withIndex("by_list", (q) => q.eq("listId", args.id))
    .collect();

  await Promise.all(items.map((item) => ctx.db.delete(item._id)));
  await ctx.db.delete(args.id);
}

export const remove = mutation({
  args: { id: v.id("shoppingLists") },
  handler: async (ctx, args) =>
    await removeListForUser(ctx, await requireUserId(ctx), args),
});

export async function reopenListForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"shoppingLists"> },
) {
  const list = await getOwned(ctx.db, args.id, userId, "Lista não encontrada");

  if (list.transactionId && (await ctx.db.get(list.transactionId)))
    await ctx.db.delete(list.transactionId);

  await ctx.db.patch(args.id, {
    status: "active",
    completedAt: undefined,
    transactionId: undefined,
  });
}

export const reopen = mutation({
  args: { id: v.id("shoppingLists") },
  handler: async (ctx, args) =>
    await reopenListForUser(ctx, await requireUserId(ctx), args),
});

export const completeListArgs = {
  id: v.id("shoppingLists"),
  completedAt: v.optional(v.number()),
  categoryId: v.optional(v.id("categories")),
  creditCardId: v.optional(v.id("creditCards")),
};

export async function completeListForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof completeListArgs>,
) {
  const list = await getOwned(ctx.db, args.id, userId, "Lista não encontrada");

  if (list.status === "completed") return list.transactionId;

  const completedAt = args.completedAt ?? Date.now();

  const created = await addTransactionForUser(
    ctx,
    userId,
    {
      type: "expense",
      name: list.name,
      amountCents: list.totalCents,
      date: completedAt,
      status: args.creditCardId ? "pending" : "paid",
      categoryId: args.categoryId,
      isCredit: !!args.creditCardId,
      creditCardId: args.creditCardId,
      isRecurring: false,
      includeInStats: true,
    },
    args.creditCardId
      ? {}
      : { competence: { month: list.month, year: list.year } },
  );
  const txId = ctx.db.normalizeId("transactions", created) ?? undefined;

  await ctx.db.patch(args.id, {
    status: "completed",
    completedAt,
    transactionId: txId,
  });

  return txId;
}

export const complete = mutation({
  args: completeListArgs,
  handler: async (ctx, args) =>
    await completeListForUser(ctx, await requireUserId(ctx), args),
});

export async function changeListTotal(
  ctx: MutationCtx,
  listId: Id<"shoppingLists">,
  deltaCents: number,
) {
  const list = await ctx.db.get(listId);
  if (!list) return;
  const totalCents = Math.max(0, list.totalCents + deltaCents);
  await ctx.db.patch(listId, { totalCents });
  if (list.transactionId && (await ctx.db.get(list.transactionId)))
    await ctx.db.patch(list.transactionId, { amountCents: totalCents });
}
