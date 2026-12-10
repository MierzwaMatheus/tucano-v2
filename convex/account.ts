import { ConvexError, v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalQuery, mutation, type MutationCtx } from "./_generated/server";
import { assertNotRevoked } from "./gatekeyRevocations";
import { currentUserId, emailOf, isGateKey, profileOf } from "./lib/currentUser";

/**
 * Chamada pela tela logo depois do login. Liga a conta do GateKey (`sub`) à conta do
 * Tucano com o mesmo e-mail (a dos dados antigos) ou cria uma conta nova.
 */
export const ensure = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity || !isGateKey(identity)) throw new ConvexError("Usuário não autenticado");
    await assertNotRevoked(ctx, identity);
    const linked = await ctx.db
      .query("gatekeyAccounts")
      .withIndex("by_sub", (q) => q.eq("sub", identity.subject))
      .unique();
    // Nome e foto seguem o perfil do GateKey (o Telegram e o agente leem daqui).
    const { name, picture } = profileOf(identity);
    if (linked) {
      await syncProfile(ctx, linked.userId, name, picture);
      return linked.userId;
    }

    const email = emailOf(identity);
    if (!email) throw new ConvexError("O GateKey não enviou o e-mail da conta.");
    const existing = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", email))
      .first();
    const userId =
      existing?._id ??
      (await ctx.db.insert("users", {
        email,
        createdAt: Date.now(),
        ...(identity.name ? { name: identity.name } : {}),
      }));
    await ctx.db.insert("gatekeyAccounts", { sub: identity.subject, userId, linkedAt: Date.now() });
    await syncProfile(ctx, userId, name, picture);
    return userId;
  },
});

async function syncProfile(
  ctx: MutationCtx,
  userId: Id<"users">,
  name: string | undefined,
  picture: string | undefined,
) {
  const user = await ctx.db.get(userId);
  if (!user) return;
  const patch: { name?: string; photoUrl?: string } = {};
  if (name && name !== user.name) patch.name = name;
  if (picture && picture !== user.photoUrl) patch.photoUrl = picture;
  if (Object.keys(patch).length > 0) await ctx.db.patch(userId, patch);
}

/** Usuário da sessão, para quem roda dentro de uma action (ex.: a autorização do MCP). */
export const currentUser = internalQuery({
  args: {},
  handler: async (ctx) => await currentUserId(ctx),
});

/** Conta do GateKey (`sub`) ligada a um usuário do Tucano, ou null. */
export const gatekeySubOf = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, { userId }) =>
    (await ctx.db
      .query("gatekeyAccounts")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .first())?.sub ?? null,
});
