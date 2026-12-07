import { v } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { getOwned, requireUserId } from "./lib/ownership";

export const search = query({
  args: { term: v.string() },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    if (args.term.length < 2) return [];

    const termLower = args.term.toLowerCase();

    return await ctx.db
      .query("productCatalog")
      .withIndex("by_user_name", (q) =>
        q
          .eq("userId", userId)
          .gte("nameLower", termLower)
          .lt("nameLower", termLower + "￿"),
      )
      .take(10);
  },
});

export async function listCatalogForUser(ctx: QueryCtx, userId: Id<"users">) {
  return await ctx.db
    .query("productCatalog")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .collect();
}

export const listAll = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listCatalogForUser(ctx, userId);
  },
});

export async function removeCatalogItemForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"productCatalog"> },
) {
  await getOwned(ctx.db, args.id, userId, "Produto não encontrado");
  await ctx.db.delete(args.id);
}

export const remove = mutation({
  args: { id: v.id("productCatalog") },
  handler: async (ctx, args) =>
    await removeCatalogItemForUser(ctx, await requireUserId(ctx), args),
});
