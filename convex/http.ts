import { GateKeyLogoutTokenError, verifyLogoutToken } from "@gatekey/convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { gatekeyConfig } from "./lib/gatekey";
import { auth } from "./auth";
import { mcp } from "./mcp";
import router from "./router";
import { connectWidget, widgetLimits } from "./widgetHttp";

const http = router;

auth.addHttpRoutes(http);
mcp.registerRoutes(http);

// Back-channel logout do GateKey: corta na hora o token de quem perdeu o acesso.
http.route({
  path: "/gatekey/logout",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const token = (await request.formData().catch(() => null))?.get("logout_token");
    if (typeof token !== "string") return new Response("logout_token ausente", { status: 400 });
    const { issuer, clientId, jwksUrl } = gatekeyConfig();
    try {
      const { sub, gv } = await verifyLogoutToken({ token, issuer, clientId, jwksUrl });
      await ctx.runMutation(internal.gatekeyRevocations.record, { sub, gv });
    } catch (err) {
      if (err instanceof GateKeyLogoutTokenError) return new Response("invalid", { status: 400 });
      throw err; // falha nossa: o GateKey tenta de novo
    }
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }),
});

http.route({ path: "/widget/token", method: "POST", handler: connectWidget });
http.route({ path: "/widget/limits", method: "GET", handler: widgetLimits });

export default http;
