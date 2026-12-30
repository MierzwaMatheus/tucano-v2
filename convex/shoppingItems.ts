import { ConvexError, v, ObjectType } from "convex/values";
import { mutation, MutationCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getOwned, requireUserId } from "./lib/ownership";
import {
  changeListTotal,
  completeListForUser,
  reopenListForUser,
} from "./shoppingLists";

export const addItemArgs = {
  listId: v.id("shoppingLists"),
  catalogItemId: v.optional(v.id("productCatalog")),
  name: v.string(),
  unit: v.string(),
  quantity: v.number(),
  unitPriceCents: v.number(),
  brand: v.optional(v.string()),
  categoryId: v.optional(v.id("categories")),
};

export async function addItemForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof addItemArgs>,
) {
  await getOwned(ctx.db, args.listId, userId, "Lista não encontrada");
  if (args.catalogItemId)
    await getOwned(
      ctx.db,
      args.catalogItemId,
      userId,
      "Produto não encontrado",
    );
  if (args.categoryId)
    await getOwned(ctx.db, args.categoryId, userId, "Categoria não encontrada");

  const totalCents = Math.round(args.unitPriceCents * args.quantity);
  let finalCatalogItemId = args.catalogItemId;

  if (args.catalogItemId && args.brand) {
    const catalogItem = await ctx.db.get(args.catalogItemId);
    if (catalogItem && catalogItem.defaultBrand !== args.brand) {
      const newCatalogId = await ctx.db.insert("productCatalog", {
        userId,
        name: args.name,
        nameLower: args.name.toLowerCase(),
        defaultUnit: args.unit,
        defaultBrand: args.brand,
        categoryId: args.categoryId,
        lastPriceCents: args.unitPriceCents,
        priceHistory: [
          {
            priceCents: args.unitPriceCents,
            date: Date.now(),
            listId: args.listId,
          },
        ],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      finalCatalogItemId = newCatalogId;
    }
  }

  await ctx.db.insert("shoppingItems", {
    listId: args.listId,
    userId,
    catalogItemId: finalCatalogItemId,
    name: args.name,
    unit: args.unit,
    quantity: args.quantity,
    unitPriceCents: args.unitPriceCents,
    totalCents,
    brand: args.brand,
    categoryId: args.categoryId,
    isPurchased: false,
    createdAt: Date.now(),
  });

  await changeListTotal(ctx, args.listId, totalCents);

  if (finalCatalogItemId) {
    const catalogItemToUpdate = await ctx.db.get(finalCatalogItemId);
    if (
      catalogItemToUpdate &&
      catalogItemToUpdate.lastPriceCents !== args.unitPriceCents
    ) {
      await ctx.db.patch(finalCatalogItemId, {
        lastPriceCents: args.unitPriceCents,
        priceHistory: [
          ...catalogItemToUpdate.priceHistory,
          {
            priceCents: args.unitPriceCents,
            date: Date.now(),
            listId: args.listId,
          },
        ],
        updatedAt: Date.now(),
      });
    }
  } else if (!args.catalogItemId && args.brand) {
    await ctx.db.insert("productCatalog", {
      userId,
      name: args.name,
      nameLower: args.name.toLowerCase(),
      defaultUnit: args.unit,
      defaultBrand: args.brand,
      categoryId: args.categoryId,
      lastPriceCents: args.unitPriceCents,
      priceHistory: [
        {
          priceCents: args.unitPriceCents,
          date: Date.now(),
          listId: args.listId,
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
}

export const addItem = mutation({
  args: addItemArgs,
  handler: async (ctx, args) =>
    await addItemForUser(ctx, await requireUserId(ctx), args),
});

export async function togglePurchasedForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { itemId: Id<"shoppingItems"> },
) {
  const item = await getOwned(
    ctx.db,
    args.itemId,
    userId,
    "Item não encontrado",
  );

  const newState = !item.isPurchased;
  const purchasedAt = newState ? Date.now() : undefined;

  await ctx.db.patch(args.itemId, {
    isPurchased: newState,
    purchasedAt,
  });

  const list = await ctx.db.get(item.listId);
  if (!list) return;
  if (!newState) {
    if (list.status === "completed")
      await reopenListForUser(ctx, userId, { id: list._id });
    return;
  }

  const remaining = await ctx.db
    .query("shoppingItems")
    .withIndex("by_list_purchased", (q) =>
      q.eq("listId", item.listId).eq("isPurchased", false),
    )
    .first();
  if (!remaining) await completeListForUser(ctx, userId, { id: list._id });
}

export const togglePurchased = mutation({
  args: { itemId: v.id("shoppingItems") },
  handler: async (ctx, args) =>
    await togglePurchasedForUser(ctx, await requireUserId(ctx), args),
});

export const updateItemArgs = {
  id: v.id("shoppingItems"),
  name: v.optional(v.string()),
  unit: v.optional(v.string()),
  quantity: v.optional(v.number()),
  unitPriceCents: v.optional(v.number()),
  brand: v.optional(v.string()),
  categoryId: v.optional(v.id("categories")),
};

export async function updateItemForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof updateItemArgs>,
) {
  const item = await getOwned(ctx.db, args.id, userId, "Item não encontrado");
  if (args.categoryId)
    await getOwned(ctx.db, args.categoryId, userId, "Categoria não encontrada");

  const name = args.name === undefined ? item.name : args.name.trim();
  if (!name) throw new ConvexError("Informe o nome.");
  const newQty = args.quantity ?? item.quantity;
  const newPrice = args.unitPriceCents ?? item.unitPriceCents;
  const newTotal = Math.round(newQty * newPrice);
  const delta = newTotal - item.totalCents;

  await ctx.db.patch(args.id, {
    name,
    unit: args.unit ?? item.unit,
    quantity: newQty,
    unitPriceCents: newPrice,
    totalCents: newTotal,
    brand: args.brand ?? item.brand,
    categoryId: args.categoryId ?? item.categoryId,
  });

  await changeListTotal(ctx, item.listId, delta);
}

export const updateItem = mutation({
  args: updateItemArgs,
  handler: async (ctx, args) =>
    await updateItemForUser(ctx, await requireUserId(ctx), args),
});

export async function deleteItemForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"shoppingItems"> },
) {
  const item = await getOwned(ctx.db, args.id, userId, "Item não encontrado");

  await ctx.db.delete(args.id);

  await changeListTotal(ctx, item.listId, -item.totalCents);
}

export const deleteItem = mutation({
  args: { id: v.id("shoppingItems") },
  handler: async (ctx, args) =>
    await deleteItemForUser(ctx, await requireUserId(ctx), args),
});
