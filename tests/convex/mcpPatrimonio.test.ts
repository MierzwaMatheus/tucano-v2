// @ts-nocheck
/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import mcpTest from "@convex-dev/mcp/test";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { ALL, asGateKeyUser, installFakeGateKey } from "./gatekeyFake";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";

vi.mock("../../convex/mcpPatrimonio/wishes", async () => {
  const { tool, READ, readOnly } = await import("../../convex/lib/mcpTool");
  return {
    wishTools: {
      patrimonio_probe: tool({
        title: "Sonda",
        description: "Ferramenta de teste do registro modular.",
        annotations: readOnly,
        scope: READ,
        handler: async () => "registrada",
      }),
    },
  };
});

const modules = import.meta.glob("../../convex/**/*.ts");

beforeEach(() => installFakeGateKey());

beforeAll(() => {
  process.env.CONVEX_SITE_URL = "https://example.convex.site";
  process.env.MCP_CONSENT_URL = "https://example.com/mcp/consent";
});
afterAll(() => {
  delete process.env.CONVEX_SITE_URL;
  delete process.env.MCP_CONSENT_URL;
});

async function rpc(t, apiKey: string, method: string, params: Record<string, unknown>) {
  const res = await t.fetch("/mcp", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "MCP-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  return await res.json();
}

describe("MCP do Patrimônio", () => {
  test("tool criada num módulo de mcpPatrimonio entra no servidor", async () => {
    const t = convexTest(schema, modules);
    mcpTest.register(t);
    const userId = await t.run((ctx) => ctx.db.insert("users", { email: "p@test.dev" }));
    await asGateKeyUser(t, userId, ALL);
    const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, { userId, name: "test" });

    const list = await rpc(t, apiKey, "tools/list", {});
    expect(list.result.tools.map((x) => x.name)).toContain("patrimonio_probe");

    const call = await rpc(t, apiKey, "tools/call", { name: "patrimonio_probe", arguments: {} });
    expect(call.result.isError).toBeFalsy();
    expect(call.result.content[0].text).toContain("registrada");
  });
});
