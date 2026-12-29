import { v } from "convex/values";
import { internal } from "../_generated/api";
import {
  READ,
  WRITE,
  readOnly,
  tool,
  write,
  type McpToolSet,
} from "../lib/mcpTool";

export const upcomingTools: McpToolSet = {
  list_upcoming: tool({
    title: "Próximos vencimentos",
    description:
      "O que está vencido (últimos 3 meses) e o que vence nos próximos dias (days, de 0 a 60; padrão 7), por data. toPay traz contas e faturas de cartão, uma linha por fatura com o valor que falta (open true = ainda aberta, valor até agora). toReceive traz as receitas pendentes. daysUntilDue negativo = dias de atraso. Valores em reais.",
    args: { days: v.optional(v.number()) },
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, args, user) =>
      ctx.runQuery(internal.mcpUpcoming.handlers.mcpListUpcoming, {
        userId: user.userId,
        ...args,
      }),
  }),
  get_due_notice: tool({
    title: "Ver aviso de vencimentos",
    description:
      "Diz se o aviso diário de vencimentos no Telegram está ligado (enabled) e se a conta tem Telegram ligado (telegramLinked).",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.mcpUpcoming.handlers.mcpGetDueNotice, {
        userId: user.userId,
      }),
  }),
  set_due_notice: tool({
    title: "Ligar ou desligar aviso de vencimentos",
    description:
      "Liga (enabled true) ou desliga o aviso diário no Telegram, às 8h, com o que vence hoje, amanhã e o que venceu há 1, 3 ou 7 dias.",
    args: { enabled: v.boolean() },
    annotations: { ...write, idempotentHint: true },
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpUpcoming.handlers.mcpSetDueNotice, {
        userId: user.userId,
        ...args,
      }),
  }),
};
