// Usuário da sessão no Tucano. Só o GateKey entra: o token precisa trazer a permissão
// (leitura em query, gravação em mutation) e a conta do GateKey ligada a uma conta do Tucano.
import { getAccessFromIdentity, hasAccess } from "@gatekey/convex/server";
import { ConvexError } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { assertNotRevoked } from "../gatekeyRevocations";
import { gatekeyConfig } from "./gatekey";
import { NEEDS, type Permission } from "./gatekeyServer";

export type { Permission };

type Ctx = QueryCtx | MutationCtx;
type Identity = NonNullable<Awaited<ReturnType<QueryCtx["auth"]["getUserIdentity"]>>>;

export function isGateKey(identity: Identity): boolean {
  return identity.issuer.replace(/\/$/, "") === gatekeyConfig().issuer;
}

function parse(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

/** E-mail verificado que o GateKey põe no token (`profile.email`, aninhado ou achatado). */
export function emailOf(identity: Identity): string | null {
  const raw = identity as Record<string, unknown>;
  const profile = parse(raw.profile) as Record<string, unknown> | null;
  const email = profile?.email ?? raw["profile.email"] ?? raw.email;
  return typeof email === "string" && email.trim() ? email.trim().toLowerCase() : null;
}

/** Nome e foto do perfil do GateKey, quando o token traz. */
export function profileOf(identity: Identity): { name?: string; picture?: string } {
  const raw = identity as Record<string, unknown>;
  const profile = (parse(raw.profile) as Record<string, unknown> | null) ?? {};
  const pick = (...values: unknown[]) =>
    values.find((x): x is string => typeof x === "string" && x.trim() !== "")?.trim();
  return {
    name: pick(profile.name, raw["profile.name"], raw.name),
    picture: pick(profile.picture, raw["profile.picture"], raw.pictureUrl, raw.picture),
  };
}

/** Conta do Tucano da sessão; exige a permissão pedida. null sem login ou antes de `account.ensure`. */
export async function currentUserId(ctx: Ctx, need?: Permission): Promise<Id<"users"> | null> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity || !isGateKey(identity)) return null;
  await assertNotRevoked(ctx, identity);
  if (
    need &&
    !hasAccess(getAccessFromIdentity(identity as Record<string, unknown>), { permission: need })
  ) {
    throw new ConvexError(`Você não tem permissão para ${NEEDS[need]} no Tucano.`);
  }
  const link = await ctx.db
    .query("gatekeyAccounts")
    .withIndex("by_sub", (q) => q.eq("sub", identity.subject))
    .unique();
  return link?.userId ?? null;
}

/** Mutation grava, query só lê. */
function needOf(ctx: Ctx): Permission {
  return "insert" in ctx.db ? "tucano:write" : "tucano:read";
}

/** Troca direta do `getAuthUserId` do Convex Auth: a permissão vem do tipo da função. */
export async function getAuthUserId(ctx: Ctx): Promise<Id<"users"> | null> {
  return await currentUserId(ctx, needOf(ctx));
}
