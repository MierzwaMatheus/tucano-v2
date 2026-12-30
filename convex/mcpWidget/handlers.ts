import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import { asToolError, formatDate } from "../lib/mcpHelpers";
import { disconnectForUser, listDevicesForUser } from "../widget";

const userId = v.id("users");

export const mcpListWidgets = internalQuery({
  args: { userId },
  handler: async (ctx, args) =>
    asToolError(async () => ({
      widgets: (await listDevicesForUser(ctx, args.userId)).map((device) => ({
        id: device._id,
        name: device.name,
        connectedOn: formatDate(device.createdAt),
        lastUsedOn: device.lastUsedAt ? formatDate(device.lastUsedAt) : null,
      })),
    })),
});

export const mcpDisconnectWidget = internalMutation({
  args: { userId, widget: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const id = ctx.db.normalizeId("widgetDevices", args.widget);
      if (!id) throw new ConvexError("Widget não encontrado.");
      await disconnectForUser(ctx, args.userId, id);
      return { disconnected: id };
    }),
});
