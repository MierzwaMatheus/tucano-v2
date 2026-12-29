import { httpRouter } from "convex/server";
import { telegramWebhook } from "./telegramWebhook";

const http = httpRouter();

http.route({
  path: "/telegram/webhook",
  method: "POST",
  handler: telegramWebhook,
});

export default http;
