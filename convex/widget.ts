import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { listLimitsForUser } from "./categoryLimits";
import { getAuthUserId } from "./lib/currentUser";
import { formatPeriod, partsInSaoPaulo } from "./lib/mcpHelpers";
import { requireUserId } from "./lib/ownership";
import { randomSecret, sha256 } from "./lib/widgetCrypto";

const CODE_TTL_MS = 5 * 60_000;
const MAX_DEVICES = 10;
const USED_RESOLUTION_MS = 60 * 60_000;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export async function listDevicesForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<Doc<"widgetDevices">[]> {
  return await ctx.db
    .query("widgetDevices")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(MAX_DEVICES);
}

export async function disconnectForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  id: Id<"widgetDevices">,
): Promise<void> {
  const device = await ctx.db.get(id);
  if (!device || device.userId !== userId)
    throw new ConvexError("Widget não encontrado.");
  await ctx.db.delete(id);
}

export const authorize = mutation({
  args: { challenge: v.string() },
  handler: async (ctx, { challenge }) => {
    const userId = await requireUserId(ctx);
    if (!CHALLENGE.test(challenge)) throw new ConvexError("Pedido inválido.");
    if ((await listDevicesForUser(ctx, userId)).length >= MAX_DEVICES)
      throw new ConvexError("Desconecte um widget antigo antes.");
    const previous = await ctx.db
      .query("widgetCodes")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(MAX_DEVICES);
    for (const row of previous) await ctx.db.delete(row._id);
    const code = randomSecret();
    await ctx.db.insert("widgetCodes", {
      userId,
      codeHash: await sha256(code),
      challenge,
      expiresAt: Date.now() + CODE_TTL_MS,
    });
    return code;
  },
});

export const exchange = internalMutation({
  args: {
    codeHash: v.string(),
    challenge: v.string(),
    tokenHash: v.string(),
    name: v.string(),
  },
  handler: async (ctx, args) => {
    const row = await ctx.db
      .query("widgetCodes")
      .withIndex("by_code", (q) => q.eq("codeHash", args.codeHash))
      .unique();
    if (!row) return false;
    await ctx.db.delete(row._id);
    if (row.expiresAt <= Date.now() || row.challenge !== args.challenge)
      return false;
    await ctx.db.insert("widgetDevices", {
      userId: row.userId,
      name: args.name,
      tokenHash: args.tokenHash,
      createdAt: Date.now(),
    });
    return true;
  },
});

export const useDevice = internalMutation({
  args: { tokenHash: v.string() },
  handler: async (ctx, { tokenHash }) => {
    const device = await ctx.db
      .query("widgetDevices")
      .withIndex("by_token", (q) => q.eq("tokenHash", tokenHash))
      .unique();
    if (!device) return null;
    if (Date.now() - (device.lastUsedAt ?? 0) > USED_RESOLUTION_MS)
      await ctx.db.patch(device._id, { lastUsedAt: Date.now() });
    return device.userId;
  },
});

export const limits = internalQuery({
  args: { userId: v.id("users"), now: v.number() },
  handler: async (ctx, { userId, now }) => {
    const { month, year } = partsInSaoPaulo(now);
    const rows = await listLimitsForUser(ctx, userId, { month, year });
    return {
      month: formatPeriod(month, year),
      limits: rows.map(({ name, icon, limitCents, usedCents }) => ({
        name,
        icon: icon ?? "",
        limitCents,
        usedCents,
      })),
    };
  },
});

export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return (await listDevicesForUser(ctx, userId)).map((device) => ({
      id: device._id,
      name: device.name,
      createdAt: device.createdAt,
      lastUsedAt: device.lastUsedAt,
    }));
  },
});

export const disconnect = mutation({
  args: { id: v.id("widgetDevices") },
  handler: async (ctx, { id }) =>
    await disconnectForUser(ctx, await requireUserId(ctx), id),
});
