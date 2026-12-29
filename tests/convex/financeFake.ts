// @ts-nocheck
import { convexTest } from "convex-test";
import mcpTest from "@convex-dev/mcp/test";
import schema from "../../convex/schema";
import { internal } from "../../convex/_generated/api";
import { asGateKeyUser } from "./gatekeyFake";

export const day = (year, month, date) => Date.UTC(year, month - 1, date, 15);

export async function financeSetup(modules) {
  const t = convexTest(schema, modules);
  mcpTest.register(t);
  const userId = await t.run((c) => c.db.insert("users", { email: `${Math.random()}@test.dev`, telegramId: "42" }));
  const asUser = await asGateKeyUser(t, userId);
  const cardId = await t.run((c) =>
    c.db.insert("creditCards", { userId, name: "Nubank", closingDay: 20, paymentDay: 5, isEnabled: true, createdAt: 1 }),
  );
  const categoryId = await t.run((c) =>
    c.db.insert("categories", { userId, name: "Mercado", type: "expense", isActive: true, createdAt: 1 }),
  );
  const all = (table = "transactions") => t.run((c) => c.db.query(table).collect());
  const insertTx = (extra = {}) =>
    t.run((c) =>
      c.db.insert("transactions", {
        userId, type: "expense", name: "Conta", amountCents: 1000, date: day(2026, 3, 10), status: "pending",
        isCredit: false, isRecurring: false, includeInStats: true, competenceMonth: 3, competenceYear: 2026,
        createdAt: 1, ...extra,
      }),
    );
  const get = (id) => t.run((c) => c.db.get(id));
  const bot = (fn) => t.run((c) => fn({ runQuery: c.runQuery.bind(c), runMutation: c.runMutation.bind(c) }));
  const mcp = async (name, args = {}) => {
    const { apiKey } = await t.action(internal.mcp.createApiKeyForUser, { userId, name: "test" });
    const res = await t.fetch("/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    });
    const { result } = await res.json();
    const text = result?.content?.[0]?.text;
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
    return { isError: !!result?.isError, text, data, structured: result?.structuredContent };
  };
  return { t, userId, asUser, cardId, categoryId, all, insertTx, get, bot, mcp };
}
