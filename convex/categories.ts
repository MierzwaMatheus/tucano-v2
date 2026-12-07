import { v, ObjectType } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { getOwned, requireUserId } from "./lib/ownership";

export const categoryType = v.union(
  v.literal("shopping"),
  v.literal("income"),
  v.literal("expense"),
  v.literal("all"),
);

const listCategoriesArgs = { type: v.optional(categoryType) };

export async function listCategoriesForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: ObjectType<typeof listCategoriesArgs>,
) {
  const type = args.type;
  if (type) {
    return await ctx.db
      .query("categories")
      .withIndex("by_user_type", (q) => q.eq("userId", userId).eq("type", type))
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();
  }

  return await ctx.db
    .query("categories")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .filter((q) => q.eq(q.field("isActive"), true))
    .collect();
}

export const list = query({
  args: listCategoriesArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listCategoriesForUser(ctx, userId, args);
  },
});

export const createCategoryArgs = {
  name: v.string(),
  type: categoryType,
  color: v.optional(v.string()),
  icon: v.optional(v.string()),
};

export async function createCategoryForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof createCategoryArgs>,
) {
  return await ctx.db.insert("categories", {
    userId,
    name: args.name,
    type: args.type,
    color: args.color,
    icon: args.icon,
    isActive: true,
    createdAt: Date.now(),
  });
}

export const create = mutation({
  args: createCategoryArgs,
  handler: async (ctx, args) =>
    await createCategoryForUser(ctx, await requireUserId(ctx), args),
});

export const updateCategoryArgs = {
  id: v.id("categories"),
  name: v.optional(v.string()),
  color: v.optional(v.string()),
  icon: v.optional(v.string()),
};

export async function updateCategoryForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof updateCategoryArgs>,
) {
  await getOwned(ctx.db, args.id, userId, "Categoria não encontrada");
  const { id, ...rest } = args;
  await ctx.db.patch(id, rest);
}

export const update = mutation({
  args: updateCategoryArgs,
  handler: async (ctx, args) =>
    await updateCategoryForUser(ctx, await requireUserId(ctx), args),
});

export async function deactivateCategoryForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"categories"> },
) {
  await getOwned(ctx.db, args.id, userId, "Categoria não encontrada");
  await ctx.db.patch(args.id, { isActive: false });
}

export const deactivate = mutation({
  args: { id: v.id("categories") },
  handler: async (ctx, args) =>
    await deactivateCategoryForUser(ctx, await requireUserId(ctx), args),
});
