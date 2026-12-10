import { convexAuth } from "@convex-dev/auth/server";
import { currentUserId } from "./lib/currentUser";
import { query } from "./_generated/server";

// Login antigo desligado: sem provedores, ninguém entra nem cria conta por aqui. O login é
// o GateKey (auth.config.ts); as tabelas do Convex Auth ficam pelos dados que já existem.
export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [],
});

export const loggedInUser = query({
  handler: async (ctx) => {
    const userId = await currentUserId(ctx);
    if (!userId) {
      return null;
    }
    const user = await ctx.db.get(userId);
    if (!user) {
      return null;
    }
    return user;
  },
});
