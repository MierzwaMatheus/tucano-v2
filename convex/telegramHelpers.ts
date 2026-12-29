import { v } from "convex/values";
import { Doc, Id } from "./_generated/dataModel";
import {
  DatabaseReader,
  DatabaseWriter,
  internalMutation,
  internalQuery,
} from "./_generated/server";
import { addTransactionForUser, summarizeForUser } from "./transactions";
import { partsInSaoPaulo } from "./lib/mcpHelpers";

export async function findUserByTelegramId(
  db: DatabaseReader,
  telegramId: string,
): Promise<Doc<"users"> | null> {
  return await db
    .query("users")
    .withIndex("by_telegram_id", (q) => q.eq("telegramId", telegramId))
    .first();
}

export async function findActiveShoppingList(
  db: DatabaseReader,
  userId: Id<"users">,
  listName?: string,
  month?: number,
  year?: number,
): Promise<Doc<"shoppingLists"> | null> {
  if (listName) {
    const lists = await db
      .query("shoppingLists")
      .withIndex("by_user_status", (q) =>
        q.eq("userId", userId).eq("status", "active"),
      )
      .collect();

    const match = lists.find((l) =>
      l.name.toLowerCase().includes(listName.toLowerCase()),
    );
    if (match) return match;
  }

  if (month && year) {
    return await db
      .query("shoppingLists")
      .withIndex("by_user_month", (q) =>
        q.eq("userId", userId).eq("year", year).eq("month", month),
      )
      .first();
  }

  return await db
    .query("shoppingLists")
    .withIndex("by_user_status", (q) =>
      q.eq("userId", userId).eq("status", "active"),
    )
    .order("desc")
    .first();
}

export async function createShoppingList(
  db: DatabaseWriter,
  userId: Id<"users">,
  name: string,
  month: number,
  year: number,
  budgetCents: number = 0,
): Promise<Id<"shoppingLists">> {
  return await db.insert("shoppingLists", {
    userId,
    name,
    month,
    year,
    budgetCents,
    totalCents: 0,
    status: "active",
    createdAt: Date.now(),
  });
}

export async function addShoppingItem(
  db: DatabaseWriter,
  userId: Id<"users">,
  listId: Id<"shoppingLists">,
  name: string,
  unit: string,
  quantity: number,
  unitPriceCents: number,
  categoryId?: Id<"categories">,
): Promise<void> {
  const totalCents = Math.round(unitPriceCents * quantity);

  await db.insert("shoppingItems", {
    listId,
    userId,
    name,
    unit,
    quantity,
    unitPriceCents,
    totalCents,
    isPurchased: false,
    categoryId,
    createdAt: Date.now(),
  });

  const list = await db.get(listId);
  if (list) {
    await db.patch(listId, {
      totalCents: list.totalCents + totalCents,
    });
  }
}

export async function getUserActiveLists(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<Doc<"shoppingLists">[]> {
  return await db
    .query("shoppingLists")
    .withIndex("by_user_status", (q) =>
      q.eq("userId", userId).eq("status", "active"),
    )
    .take(50);
}

export const findActiveShoppingListInternal = internalQuery({
  args: {
    userId: v.id("users"),
    listName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const list = await findActiveShoppingList(
      ctx.db,
      args.userId,
      args.listName,
    );
    return list?._id ?? null;
  },
});

export const createShoppingListInternal = internalMutation({
  args: {
    userId: v.id("users"),
    name: v.string(),
    month: v.number(),
    year: v.number(),
    budgetCents: v.number(),
  },
  handler: async (ctx, args) => {
    return await createShoppingList(
      ctx.db,
      args.userId,
      args.name,
      args.month,
      args.year,
      args.budgetCents,
    );
  },
});

export const addShoppingItemInternal = internalMutation({
  args: {
    userId: v.id("users"),
    listId: v.id("shoppingLists"),
    name: v.string(),
    unit: v.string(),
    quantity: v.number(),
    unitPriceCents: v.number(),
  },
  handler: async (ctx, args) => {
    await addShoppingItem(
      ctx.db,
      args.userId,
      args.listId,
      args.name,
      args.unit,
      args.quantity,
      args.unitPriceCents,
    );
  },
});

export const addTransactionInternal = internalMutation({
  args: {
    userId: v.id("users"),
    type: v.union(v.literal("income"), v.literal("expense")),
    name: v.string(),
    amountCents: v.number(),
    description: v.optional(v.string()),
    categoryId: v.optional(v.id("categories")),
    creditCardId: v.optional(v.id("creditCards")),
    envelopeId: v.optional(v.id("envelopes")),
    installments: v.optional(v.number()),
    isRecurring: v.optional(v.boolean()),
    isSubscription: v.optional(v.boolean()),
    isPaid: v.optional(v.boolean()),
    competenceMonth: v.optional(v.number()),
    competenceYear: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const {
      userId,
      competenceMonth,
      competenceYear,
      isPaid,
      isRecurring,
      ...transaction
    } = args;
    const now = Date.now();
    await addTransactionForUser(
      ctx,
      userId,
      {
        ...transaction,
        date: now,
        status: isPaid && !args.creditCardId ? "paid" : "pending",
        isCredit: !!args.creditCardId,
        isRecurring: isRecurring ?? false,
        includeInStats: true,
      },
      competenceMonth === undefined
        ? {}
        : {
            competence: {
              month: competenceMonth,
              year: competenceYear ?? partsInSaoPaulo(now).year,
            },
          },
    );
    return null;
  },
});

export const getMonthSummaryInternal = internalQuery({
  args: {
    userId: v.id("users"),
    month: v.number(),
    year: v.number(),
  },
  handler: async (ctx, args) =>
    await summarizeForUser(ctx, args.userId, {
      month: args.month,
      year: args.year,
    }),
});

export const getUserActiveListsInternal = internalQuery({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    return await getUserActiveLists(ctx.db, args.userId);
  },
});

export const findUserByTelegramIdInternal = internalQuery({
  args: {
    telegramId: v.string(),
  },
  handler: async (ctx, args) => {
    return await findUserByTelegramId(ctx.db, args.telegramId);
  },
});

export const linkTelegramIdInternal = internalMutation({
  args: {
    userId: v.id("users"),
    telegramId: v.string(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) throw new Error("User not found");

    await ctx.db.patch(args.userId, {
      telegramId: args.telegramId,
    });
  },
});

export const getCreditCardsInternal = internalQuery({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("creditCards")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .filter((q) => q.eq(q.field("isEnabled"), true))
      .collect();
  },
});

export const getCategoriesInternal = internalQuery({
  args: {
    userId: v.id("users"),
    type: v.optional(
      v.union(
        v.literal("shopping"),
        v.literal("income"),
        v.literal("expense"),
        v.literal("all"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { userId, type } = args;
    if (type) {
      return await ctx.db
        .query("categories")
        .withIndex("by_user_type", (q) =>
          q.eq("userId", userId).eq("type", type),
        )
        .filter((q) => q.eq(q.field("isActive"), true))
        .collect();
    }
    return await ctx.db
      .query("categories")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();
  },
});

export const findCategoryByNameInternal = internalQuery({
  args: {
    userId: v.id("users"),
    categoryName: v.string(),
  },
  handler: async (ctx, args) => {
    const { userId, categoryName } = args;
    const categories = await ctx.db
      .query("categories")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .filter((q) => q.eq(q.field("isActive"), true))
      .collect();

    const match = categories.find((c) =>
      c.name.toLowerCase().includes(categoryName.toLowerCase()),
    );
    return match?._id ?? null;
  },
});

export const findCreditCardByNameInternal = internalQuery({
  args: {
    userId: v.id("users"),
    cardName: v.string(),
  },
  handler: async (ctx, args) => {
    const cards = await ctx.db
      .query("creditCards")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .filter((q) => q.eq(q.field("isEnabled"), true))
      .collect();

    const searchName = args.cardName.toLowerCase();
    const match = cards.find(
      (c) =>
        c.name.toLowerCase().includes(searchName) ||
        searchName.includes(c.name.toLowerCase()),
    );
    return match?._id ?? null;
  },
});

export const getTransactionsInternal = internalQuery({
  args: {
    userId: v.id("users"),
    month: v.optional(v.number()),
    year: v.optional(v.number()),
    type: v.optional(v.union(v.literal("income"), v.literal("expense"))),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { userId, type } = args;
    const current = partsInSaoPaulo(Date.now());
    const month = args.month ?? current.month;
    const year = args.year ?? current.year;
    const results = type
      ? await ctx.db
          .query("transactions")
          .withIndex("by_user_type_period", (q) =>
            q
              .eq("userId", userId)
              .eq("type", type)
              .eq("competenceYear", year)
              .eq("competenceMonth", month),
          )
          .order("desc")
          .take(args.limit ?? 50)
      : await ctx.db
          .query("transactions")
          .withIndex("by_user_period", (q) =>
            q
              .eq("userId", userId)
              .eq("competenceYear", year)
              .eq("competenceMonth", month),
          )
          .order("desc")
          .take(args.limit ?? 50);
    return results.sort((a, b) => b.date - a.date);
  },
});

export const getTransactionsByCardInternal = internalQuery({
  args: {
    userId: v.id("users"),
    cardId: v.id("creditCards"),
    month: v.number(),
    year: v.number(),
  },
  handler: async (ctx, args) => {
    const { userId, cardId, month, year } = args;
    return await ctx.db
      .query("transactions")
      .withIndex("by_card_period", (q) =>
        q
          .eq("creditCardId", cardId)
          .eq("competenceYear", year)
          .eq("competenceMonth", month),
      )
      .take(50);
  },
});

export const getShoppingListItemsInternal = internalQuery({
  args: {
    listId: v.id("shoppingLists"),
  },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("shoppingItems")
      .withIndex("by_list", (q) => q.eq("listId", args.listId))
      .take(50);
  },
});

export const getAllShoppingListsInternal = internalQuery({
  args: {
    userId: v.id("users"),
    status: v.optional(v.union(v.literal("active"), v.literal("completed"))),
  },
  handler: async (ctx, args) => {
    const { userId, status } = args;
    if (status) {
      return await ctx.db
        .query("shoppingLists")
        .withIndex("by_user_status", (q) =>
          q.eq("userId", userId).eq("status", status),
        )
        .take(50);
    }
    return await ctx.db
      .query("shoppingLists")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(50);
  },
});

export const getUserConversationContextInternal = internalQuery({
  args: {
    userId: v.id("users"),
  },
  handler: async (ctx, args) => {
    return await getUserConversationContext(ctx.db, args.userId);
  },
});

export const addMessageToContextInternal = internalMutation({
  args: {
    userId: v.id("users"),
    role: v.union(v.literal("user"), v.literal("assistant")),
    content: v.string(),
  },
  handler: async (ctx, args) => {
    await addMessageToContext(ctx.db, args.userId, args.role, args.content);
  },
});

const CONTEXT_EXPIRY_MS = 60 * 1000;
const MAX_MESSAGES = 5;

export async function getUserConversationContext(
  db: DatabaseReader,
  userId: Id<"users">,
): Promise<{ role: string; content: string; timestamp: number }[]> {
  const context = await db
    .query("conversationContext")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();

  if (!context) {
    return [];
  }

  const now = Date.now();
  const validMessages = context.messages.filter(
    (m) => now - m.timestamp < CONTEXT_EXPIRY_MS,
  );

  return validMessages.slice(-MAX_MESSAGES);
}

export async function addMessageToContext(
  db: DatabaseWriter,
  userId: Id<"users">,
  role: "user" | "assistant",
  content: string,
): Promise<void> {
  const existingContext = await db
    .query("conversationContext")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .first();

  const now = Date.now();
  const newMessage = { role, content, timestamp: now };

  if (existingContext) {
    const validMessages = existingContext.messages.filter(
      (m) => now - m.timestamp < CONTEXT_EXPIRY_MS,
    );

    const updatedMessages = [...validMessages, newMessage].slice(-MAX_MESSAGES);

    await db.patch(existingContext._id, {
      messages: updatedMessages,
      lastMessageAt: now,
    });
  } else {
    await db.insert("conversationContext", {
      userId,
      messages: [newMessage],
      lastMessageAt: now,
    });
  }
}
