import { createTool } from "@convex-dev/mcp";
import { ConvexError } from "convex/values";
import type { ActionCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { gateKeyDenial, type Permission } from "./gatekeyServer";

const baseTool = createTool<Id<"users">>();

/**
 * O agente age em nome da pessoa: a cada uso, confere no GateKey se ela ainda tem a
 * permissão (e não está suspensa). Conta que nunca entrou pelo GateKey não usa o agente.
 */
async function requireGateKeyAccess(
  ctx: Pick<ActionCtx, "runQuery">,
  userId: Id<"users">,
  need: Permission,
): Promise<void> {
  const sub = await ctx.runQuery(internal.account.gatekeySubOf, { userId });
  if (!sub) {
    throw new ConvexError("Entre no Tucano pelo GateKey e conecte o agente de novo.");
  }
  const denial = await gateKeyDenial(sub, need);
  if (denial) throw new ConvexError(denial);
}

// Toda ferramenta passa pela conferência no GateKey antes de rodar.
export const tool = ((def: {
  scope?: string;
  handler: (ctx: ActionCtx, args: unknown, user: { userId: Id<"users"> }) => unknown;
}) =>
  baseTool({
    ...def,
    handler: async (ctx: ActionCtx, args: unknown, user: { userId: Id<"users"> }) => {
      await requireGateKeyAccess(ctx, user.userId, def.scope === WRITE ? "tucano:write" : "tucano:read");
      return await def.handler(ctx, args, user);
    },
  } as never)) as unknown as typeof baseTool;

export const READ = "tucano:read";
export const WRITE = "tucano:write";

export const readOnly = { readOnlyHint: true, openWorldHint: false } as const;
export const write = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: false,
} as const;
export const destructive = {
  readOnlyHint: false,
  destructiveHint: true,
  openWorldHint: false,
} as const;

export type McpTool = ReturnType<typeof tool>;
export type McpToolSet = Record<string, McpTool>;
