// @ts-nocheck
/// <reference types="vite/client" />
// Corte imediato (back-channel logout): o GateKey avisa em POST /gatekey/logout e o Tucano
// recusa, na hora, o token com `gv` menor que o do aviso.
import { convexTest } from "convex-test";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import schema from "../../convex/schema";
import { api, internal } from "../../convex/_generated/api";
import { ISSUER, gkIdentity, installFakeGateKey } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const JWKS_URL = "https://jwks.teste.dev/jwks";
const KID = "k1";

const b64 = (data: ArrayBuffer | string) =>
  btoa(typeof data === "string" ? data : String.fromCharCode(...new Uint8Array(data)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

let privateKey: CryptoKey;
let jwks: { keys: unknown[] };

async function logoutToken(claims: Record<string, unknown> = {}, header = {}) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64(JSON.stringify({ alg: "RS256", kid: KID, typ: "logout+jwt", ...header }));
  const body = b64(
    JSON.stringify({
      iss: ISSUER,
      aud: "tucano",
      sub: "gk_ana",
      iat: now,
      exp: now + 120,
      jti: crypto.randomUUID(),
      events: { "http://schemas.openid.net/event/backchannel-logout": {} },
      gv: 5,
      ...claims,
    }),
  );
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    new TextEncoder().encode(`${head}.${body}`),
  );
  return `${head}.${body}.${b64(sig)}`;
}

function post(t, token?: string) {
  return t.fetch("/gatekey/logout", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: token === undefined ? "" : new URLSearchParams({ logout_token: token }).toString(),
  });
}

const rows = (t) => t.run((ctx) => ctx.db.query("gatekeyRevocations").collect());

// Uma chave só para o arquivo: o JWKS remoto fica em cache por URL.
beforeAll(async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  privateKey = pair.privateKey;
  const pub = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwks = { keys: [{ ...pub, kid: KID, alg: "RS256", use: "sig" }] };
});

beforeEach(() => {
  installFakeGateKey();
  process.env.GATEKEY_JWKS_URL = JWKS_URL;
  const base = globalThis.fetch;
  vi.stubGlobal("fetch", async (input, init) =>
    String(input).startsWith(JWKS_URL) ? Response.json(jwks) : base(input, init),
  );
});

afterEach(() => {
  delete process.env.GATEKEY_JWKS_URL;
  vi.unstubAllGlobals();
});

describe("POST /gatekey/logout", () => {
  test("token válido grava o aviso e responde 204", async () => {
    const t = convexTest(schema, modules);
    const res = await post(t, await logoutToken({ sub: "gk_ana", gv: 5 }));
    expect(res.status).toBe(204);
    const [row] = await rows(t);
    expect(row).toMatchObject({ sub: "gk_ana", gv: 5 });
    expect(typeof row.revokedAt).toBe("number");
  });

  test("gv menor ou igual não sobrescreve; gv maior atualiza", async () => {
    const t = convexTest(schema, modules);
    await post(t, await logoutToken({ gv: 5 }));
    await post(t, await logoutToken({ gv: 3 }));
    await post(t, await logoutToken({ gv: 5 }));
    expect((await rows(t)).map((r) => r.gv)).toEqual([5]);
    await post(t, await logoutToken({ gv: 8 }));
    expect((await rows(t)).map((r) => r.gv)).toEqual([8]);
  });

  test("token inválido responde 400 e não grava", async () => {
    const t = convexTest(schema, modules);
    const bom = await logoutToken({ gv: 5 });
    expect((await post(t, bom.slice(0, -4) + "AAAA")).status).toBe(400);
    expect((await post(t, await logoutToken({ aud: "outro-app" }))).status).toBe(400);
    expect((await post(t, "lixo")).status).toBe(400);
    expect((await post(t)).status).toBe(400);
    expect(await rows(t)).toEqual([]);
  });
});

describe("requisição com token revogado", () => {
  async function setup() {
    const t = convexTest(schema, modules);
    const userId = await t.run((ctx) => ctx.db.insert("users", { email: "ana@teste.dev" }));
    await t.run((ctx) =>
      ctx.db.insert("gatekeyAccounts", { sub: "gk_ana", userId, linkedAt: Date.now() }),
    );
    return t;
  }

  test("gv antigo é recusado em query e em mutation; gv novo passa", async () => {
    const t = await setup();
    await t.mutation(internal.gatekeyRevocations.record, { sub: "gk_ana", gv: 5 });

    const velho = gkIdentity(t, "gk_ana", "ana@teste.dev", undefined, { gv: 4 });
    await expect(velho.query(api.categories.list, {})).rejects.toThrow(/revogado/i);
    await expect(velho.mutation(api.account.ensure, {})).rejects.toThrow(/revogado/i);
    await expect(velho.query(api.users.getCurrentUser, {})).rejects.toThrow(/revogado/i);

    const novo = t.withIdentity({
      issuer: ISSUER,
      subject: "gk_ana",
      gv: 5,
      profile: { email: "ana@teste.dev" },
      access: { profiles: ["dono"], scopes: ["tucano:read", "tucano:write"], modifiers: [] },
    });
    expect(await novo.query(api.categories.list, {})).toEqual([]);
  });

  test("quem não foi avisado não é afetado", async () => {
    const t = await setup();
    const ana = t.withIdentity({
      issuer: ISSUER,
      subject: "gk_ana",
      gv: 1,
      profile: { email: "ana@teste.dev" },
      access: { profiles: ["dono"], scopes: ["tucano:read", "tucano:write"], modifiers: [] },
    });
    expect(await ana.query(api.categories.list, {})).toEqual([]);
  });
});
