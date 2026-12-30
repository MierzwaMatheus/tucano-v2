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

export const limitTools: McpToolSet = {
  list_category_limits: tool({
    title: "Limites do mês",
    description:
      "Categorias com limite de gasto no mês, da mais perto de estourar para a mais folgada. used = spent (gastos) + committed (contas fixas e parcelas do mês, pagas ou não); remaining negativo = passou. Conta pela data da compra, não pela fatura. Valores em reais.",
    args: { month: v.optional(v.string()) },
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, args, user) =>
      ctx.runQuery(internal.mcpLimits.handlers.mcpListLimits, {
        userId: user.userId,
        ...args,
      }),
  }),
  get_category_limit: tool({
    title: "Ver limite da categoria",
    description:
      "Limite de uma categoria no mês, os lançamentos que formam o valor usado (entries) e o histórico de mudanças do limite (history). limit null = sem limite.",
    args: { category: v.string(), month: v.optional(v.string()) },
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, args, user) =>
      ctx.runQuery(internal.mcpLimits.handlers.mcpGetLimit, {
        userId: user.userId,
        ...args,
      }),
  }),
  set_category_limit: tool({
    title: "Definir limite da categoria",
    description:
      "Define o limite mensal de gasto de uma categoria de despesa ou geral, em reais; 0 tira o limite. Vale do mês atual em diante e se repete todo mês; meses passados não mudam. Diga ao usuário quanto já está comprometido (committed).",
    args: { category: v.string(), limit: v.number() },
    annotations: { ...write, idempotentHint: true },
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpLimits.handlers.mcpSetLimit, {
        userId: user.userId,
        ...args,
      }),
  }),
};
