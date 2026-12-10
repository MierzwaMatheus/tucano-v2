import { query } from "./_generated/server";
import { getAuthUserId, profileOf } from "./lib/currentUser";

/**
 * Conta da sessão. Nome e foto vêm do perfil do GateKey (editado em "Minha conta" de lá);
 * o que está guardado no Tucano só vale enquanto o GateKey não manda.
 */
export const getCurrentUser = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    const user = await ctx.db.get(userId);
    if (!user) return null;
    const identity = await ctx.auth.getUserIdentity();
    const profile = identity ? profileOf(identity) : {};
    return {
      ...user,
      name: profile.name ?? user.name,
      photoUrl: profile.picture ?? user.photoUrl,
    };
  },
});
