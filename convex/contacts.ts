import { v, ObjectType } from "convex/values";
import { mutation, query, MutationCtx, QueryCtx } from "./_generated/server";
import { Id } from "./_generated/dataModel";
import { getAuthUserId } from "@convex-dev/auth/server";
import { getOwned, requireUserId } from "./lib/ownership";

export const pixKeyType = v.union(
  v.literal("cpf"),
  v.literal("cnpj"),
  v.literal("phone"),
  v.literal("email"),
  v.literal("random"),
);

const listContactsArgs = {
  upToMonth: v.optional(v.number()),
  upToYear: v.optional(v.number()),
};

export async function listContactsForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: ObjectType<typeof listContactsArgs>,
) {
  const contacts = await ctx.db
    .query("contacts")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .filter((q) => q.eq(q.field("isActive"), true))
    .collect();

  const withPending = await Promise.all(
    contacts.map(async (contact) => {
      const pending = await ctx.db
        .query("transactions")
        .withIndex("by_user_contact_status", (q) =>
          q
            .eq("userId", userId)
            .eq("contactId", contact._id)
            .eq("status", "pending"),
        )
        .collect();
      const expenses = pending.filter((t) => t.type === "expense");
      const limit =
        args.upToMonth !== undefined && args.upToYear !== undefined
          ? args.upToYear * 12 + args.upToMonth
          : Infinity;
      const inPeriod = expenses.filter(
        (t) => t.competenceYear * 12 + t.competenceMonth <= limit,
      );
      return {
        ...contact,
        pendingExpenseCents: expenses.reduce((s, t) => s + t.amountCents, 0),
        pendingExpenseCount: expenses.length,
        periodExpenseCents: inPeriod.reduce((s, t) => s + t.amountCents, 0),
        periodExpenseCount: inPeriod.length,
      };
    }),
  );

  return withPending.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

export const list = query({
  args: listContactsArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listContactsForUser(ctx, userId, args);
  },
});

export async function listPendingForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: { contactId: Id<"contacts"> },
) {
  const contact = await ctx.db.get(args.contactId);
  if (!contact || contact.userId !== userId)
    return { expenses: [], incomes: [] };

  const pending = await ctx.db
    .query("transactions")
    .withIndex("by_user_contact_status", (q) =>
      q
        .eq("userId", userId)
        .eq("contactId", args.contactId)
        .eq("status", "pending"),
    )
    .collect();

  const byDate = (a: { date: number }, b: { date: number }) => a.date - b.date;
  return {
    expenses: pending.filter((t) => t.type === "expense").sort(byDate),
    incomes: pending.filter((t) => t.type === "income").sort(byDate),
  };
}

export const listPending = query({
  args: { contactId: v.id("contacts") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return { expenses: [], incomes: [] };
    return await listPendingForUser(ctx, userId, args);
  },
});

export const createContactArgs = {
  name: v.string(),
  pixKey: v.optional(v.string()),
  pixKeyType: v.optional(pixKeyType),
};

export async function createContactForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof createContactArgs>,
) {
  if (!args.name.trim()) throw new Error("Nome obrigatório");

  return await ctx.db.insert("contacts", {
    userId,
    name: args.name.trim(),
    pixKey: args.pixKey,
    pixKeyType: args.pixKey ? args.pixKeyType : undefined,
    isActive: true,
    createdAt: Date.now(),
  });
}

export const create = mutation({
  args: createContactArgs,
  handler: async (ctx, args) =>
    await createContactForUser(ctx, await requireUserId(ctx), args),
});

export const updateContactArgs = {
  id: v.id("contacts"),
  name: v.optional(v.string()),
  pixKey: v.optional(v.union(v.string(), v.null())),
  pixKeyType: v.optional(v.union(pixKeyType, v.null())),
};

export async function updateContactForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof updateContactArgs>,
) {
  await getOwned(ctx.db, args.id, userId, "Contato não encontrado");

  const patch: Record<string, unknown> = {};
  if (args.name !== undefined) {
    if (!args.name.trim()) throw new Error("Nome obrigatório");
    patch.name = args.name.trim();
  }
  if (args.pixKey !== undefined) patch.pixKey = args.pixKey ?? undefined;
  if (args.pixKeyType !== undefined)
    patch.pixKeyType = args.pixKeyType ?? undefined;
  await ctx.db.patch(args.id, patch);
}

export const update = mutation({
  args: updateContactArgs,
  handler: async (ctx, args) =>
    await updateContactForUser(ctx, await requireUserId(ctx), args),
});

export async function disableContactForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: { id: Id<"contacts"> },
) {
  await getOwned(ctx.db, args.id, userId, "Contato não encontrado");
  await ctx.db.patch(args.id, { isActive: false });
}

export const disable = mutation({
  args: { id: v.id("contacts") },
  handler: async (ctx, args) =>
    await disableContactForUser(ctx, await requireUserId(ctx), args),
});
