// @ts-nocheck
// Login e servidor do GateKey de mentira para os testes.
import { vi } from "vitest";

export const ISSUER = "https://auth.mmlo.app/t/mmlo";
export const ALL = ["tucano:read", "tucano:write"];
export const SERVER_SECRET = "segredo-de-teste";

/** Acesso de cada conta do GateKey (sub) no app tucano, como a API de gestão responde. */
export const gatekey = new Map<string, { permissions: string[]; suspended?: boolean }>();

export function installFakeGateKey() {
  gatekey.clear();
  process.env.GATEKEY_SERVER_SECRET = SERVER_SECRET;
  vi.stubGlobal("fetch", async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/token")) {
      const body = new URLSearchParams(String(init?.body));
      if (body.get("client_secret") !== SERVER_SECRET) {
        return Response.json({ error: "invalid_client" }, { status: 401 });
      }
      return Response.json({ access_token: "tk", expires_in: 300 });
    }
    if (url.pathname.endsWith("/api/v1/grants")) {
      const sub = url.searchParams.get("userId");
      const acc = gatekey.get(sub);
      const data = acc
        ? [{ userId: sub, suspended: !!acc.suspended, grants: [{ profile: "dono", permissions: acc.permissions }] }]
        : [];
      return Response.json({ data, nextCursor: null });
    }
    return new Response("not found", { status: 404 });
  });
}

/** Identidade do GateKey com o perfil e as permissões dados. */
export function gkIdentity(t, sub: string, email: string, permissions = ALL, extra = {}) {
  return t.withIdentity({
    issuer: ISSUER,
    subject: sub,
    profile: { email, email_verified: true, ...extra },
    access: { profiles: ["dono"], permissions },
  });
}

/** Liga um usuário do Tucano a uma conta do GateKey e devolve a sessão dele. */
export async function asGateKeyUser(t, userId, permissions = ALL) {
  const sub = `gk_${Math.random().toString(36).slice(2)}`;
  const email = await t.run(async (ctx) => {
    await ctx.db.insert("gatekeyAccounts", { sub, userId, linkedAt: Date.now() });
    return (await ctx.db.get(userId)).email;
  });
  gatekey.set(sub, { permissions });
  return Object.assign(gkIdentity(t, sub, email, permissions), { sub });
}
