// Corte imediato (back-channel logout do GateKey): guarda o maior `gv` avisado por pessoa e
// recusa token com `gv` menor.
import { GateKeyAuthError, getAccessFromIdentity, isTokenRevoked } from "@gatekey/convex/server";
import { v } from "convex/values";
import { internalMutation, type MutationCtx, type QueryCtx } from "./_generated/server";

export const record = internalMutation({
  args: { sub: v.string(), gv: v.number() },
  handler: async (ctx, { sub, gv }) => {
    const row = await ctx.db
      .query("gatekeyRevocations")
      .withIndex("by_sub", (q) => q.eq("sub", sub))
      .unique();
    if (!row) await ctx.db.insert("gatekeyRevocations", { sub, gv, revokedAt: Date.now() });
    else if (gv > row.gv) await ctx.db.patch(row._id, { gv, revokedAt: Date.now() });
    // gv menor ou igual: aviso repetido ou fora de ordem, ignora.
  },
});

type Identity = NonNullable<Awaited<ReturnType<QueryCtx["auth"]["getUserIdentity"]>>>;

/** Falha com UNAUTHENTICATED se o GateKey já avisou o corte deste token. */
export async function assertNotRevoked(ctx: QueryCtx | MutationCtx, identity: Identity) {
  const { gv } = getAccessFromIdentity(identity as Record<string, unknown>);
  const revocation = await ctx.db
    .query("gatekeyRevocations")
    .withIndex("by_sub", (q) => q.eq("sub", identity.subject))
    .unique();
  if (isTokenRevoked({ tokenGv: gv ?? undefined }, revocation)) {
    throw new GateKeyAuthError("UNAUTHENTICATED", "Acesso revogado.");
  }
}
