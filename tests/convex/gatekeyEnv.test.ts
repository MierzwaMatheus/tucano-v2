// @ts-nocheck
// Issuer, clientId, JWKS e base do servidor do GateKey vêm de variáveis do Convex;
// sem variável, vale o GateKey de produção.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const VARS = ["GATEKEY_ISSUER", "GATEKEY_CLIENT_ID", "GATEKEY_JWKS_URL", "GATEKEY_SERVER_BASE"];
const PROD = "https://auth.mmlo.app/t/mmlo";

beforeEach(() => {
  for (const v of VARS) delete process.env[v];
  vi.resetModules();
});
afterEach(() => {
  for (const v of VARS) delete process.env[v];
  vi.unstubAllGlobals();
});

describe("gatekeyConfig", () => {
  test("sem variáveis, é a produção", async () => {
    const { gatekeyConfig } = await import("../../convex/lib/gatekey");
    expect(gatekeyConfig()).toEqual({
      issuer: PROD,
      clientId: "tucano",
      jwksUrl: undefined,
      serverBase: PROD,
    });
  });

  test("as variáveis trocam issuer, clientId e JWKS; a base do servidor acompanha o issuer", async () => {
    process.env.GATEKEY_ISSUER = "http://localhost:5199/t/mmlo";
    process.env.GATEKEY_CLIENT_ID = "tucano-dev";
    process.env.GATEKEY_JWKS_URL = "https://x.convex.site/t/mmlo/jwks";
    const { gatekeyConfig } = await import("../../convex/lib/gatekey");
    expect(gatekeyConfig()).toEqual({
      issuer: "http://localhost:5199/t/mmlo",
      clientId: "tucano-dev",
      jwksUrl: "https://x.convex.site/t/mmlo/jwks",
      serverBase: "http://localhost:5199/t/mmlo",
    });
  });

  test("GATEKEY_SERVER_BASE separa a base das chamadas de servidor do issuer", async () => {
    process.env.GATEKEY_ISSUER = "http://localhost:5199/t/mmlo";
    process.env.GATEKEY_SERVER_BASE = "https://x.convex.site/t/mmlo";
    const { gatekeyConfig } = await import("../../convex/lib/gatekey");
    expect(gatekeyConfig().serverBase).toBe("https://x.convex.site/t/mmlo");
    expect(gatekeyConfig().issuer).toBe("http://localhost:5199/t/mmlo");
  });
});

describe("auth.config", () => {
  test("sem variáveis, o provedor é o de produção", async () => {
    const { default: cfg } = await import("../../convex/auth.config");
    expect(cfg.providers[0]).toMatchObject({
      issuer: PROD,
      applicationID: "tucano",
      jwks: `${PROD}/jwks`,
    });
  });

  test("com variáveis, o issuer é o de dev e o JWKS vai para o endereço alcançável", async () => {
    process.env.GATEKEY_ISSUER = "http://localhost:5199/t/mmlo";
    process.env.GATEKEY_JWKS_URL = "https://x.convex.site/t/mmlo/jwks";
    const { default: cfg } = await import("../../convex/auth.config");
    expect(cfg.providers[0]).toMatchObject({
      issuer: "http://localhost:5199/t/mmlo",
      jwks: "https://x.convex.site/t/mmlo/jwks",
    });
  });
});

describe("isGateKey", () => {
  test("aceita só o issuer configurado", async () => {
    process.env.GATEKEY_ISSUER = "http://localhost:5199/t/mmlo";
    const { isGateKey } = await import("../../convex/lib/currentUser");
    expect(isGateKey({ issuer: "http://localhost:5199/t/mmlo/" })).toBe(true);
    expect(isGateKey({ issuer: PROD })).toBe(false);
  });
});

describe("chamadas de servidor", () => {
  test("token e grants vão para GATEKEY_SERVER_BASE", async () => {
    process.env.GATEKEY_SERVER_BASE = "https://x.convex.site/t/mmlo";
    process.env.GATEKEY_SERVER_SECRET = "s";
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (input: string) => {
      urls.push(String(input));
      if (String(input).endsWith("/token")) return Response.json({ access_token: "tk", expires_in: 300 });
      return Response.json({ data: [{ grants: [{ permissions: ["tucano:read"] }] }] });
    });
    const { gateKeyDenial } = await import("../../convex/lib/gatekeyServer");
    expect(await gateKeyDenial("u1", "tucano:read")).toBeNull();
    expect(urls).toEqual([
      "https://x.convex.site/t/mmlo/token",
      "https://x.convex.site/t/mmlo/api/v1/grants?userId=u1",
    ]);
  });
});
