import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { gateKeyDenial } from "./lib/gatekeyServer";
import { randomSecret, sha256 } from "./lib/widgetCrypto";

const MAX_NAME_LENGTH = 60;

function reply(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export const connectWidget = httpAction(async (ctx, request) => {
  const body = (await request.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const { code, verifier, name } = body ?? {};
  if (typeof code !== "string" || typeof verifier !== "string")
    return reply({ error: "invalid_request" }, 400);
  const token = randomSecret();
  const connected = await ctx.runMutation(internal.widget.exchange, {
    codeHash: await sha256(code),
    challenge: await sha256(verifier),
    tokenHash: await sha256(token),
    name:
      (typeof name === "string" && name.trim().slice(0, MAX_NAME_LENGTH)) ||
      "Android",
  });
  return connected ? reply({ token }) : reply({ error: "invalid_code" }, 400);
});

export const widgetLimits = httpAction(async (ctx, request) => {
  const token = /^Bearer (.+)$/.exec(
    request.headers.get("Authorization") ?? "",
  )?.[1];
  const userId = token
    ? await ctx.runMutation(internal.widget.useDevice, {
        tokenHash: await sha256(token),
      })
    : null;
  if (!userId) return reply({ error: "disconnected" }, 401);
  const sub = await ctx.runQuery(internal.account.gatekeySubOf, { userId });
  if (!sub || (await gateKeyDenial(sub, "tucano:read")))
    return reply({ error: "no_access" }, 403);
  return reply(
    await ctx.runQuery(internal.widget.limits, { userId, now: Date.now() }),
  );
});
