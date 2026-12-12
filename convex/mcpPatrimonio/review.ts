import { v } from "convex/values";
import { internal } from "../_generated/api";
import { READ, WRITE, readOnly, tool, write, type McpToolSet } from "../lib/mcpTool";

export const reviewTools: McpToolSet = {
  get_weekly_review: tool({
    title: "Revisão da semana",
    description:
      "Revisão de domingo (18h) em 4 passos, sempre nesta ordem: 1) transferências pendentes (pendingTransfers; o passo conta sozinho se não houver nenhuma), 2) atualizar saldos dos potes, 3) ver o bestiário da semana, 4) abrir o baú. Mostra o estado de cada passo, o prêmio do baú e baús de semanas anteriores ainda fechados (pendingChests). Pode ser feita em qualquer dia da semana; semana pulada não perde nada. Valores em CENTAVOS.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.review.getWeeklyReviewInternal, { userId: user.userId }),
  }),
  complete_review_step: tool({
    title: "Marcar passo da revisão",
    description:
      "Marca um passo da revisão da semana, na ordem: transfers (ele revisou as transferências pendentes), balances (ele atualizou os saldos dos potes), bestiary (ele viu o bestiário; mostre get_bestiary antes). Fora de ordem dá erro. Só marque o que o usuário disse que fez. O baú (passo 4) é open_chest.",
    args: {
      step: v.union(v.literal("transfers"), v.literal("balances"), v.literal("bestiary")),
    },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.review.completeReviewStepInternal, {
        userId: user.userId,
        ...args,
      }),
  }),
  open_chest: tool({
    title: "Abrir o baú",
    description:
      "Abre o baú da revisão (passo 4, uma vez por revisão) e conclui a revisão. Quase sempre sai prêmio de jogo (item ou capítulo da temporada, ou decoração da fortaleza); às vezes um pergaminho de compra livre, que pula a sala de espera até o teto e sai da verba de diversão. Sem reviewId, abre o baú da semana ou o mais antigo ainda fechado. Confirme com o usuário antes de abrir: o sorteio não se desfaz.",
    args: { reviewId: v.optional(v.id("weeklyReviews")) },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.chest.openChestInternal, {
        userId: user.userId,
        ...args,
      }),
  }),
};
