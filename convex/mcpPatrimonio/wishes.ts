import { v } from "convex/values";
import { internal } from "../_generated/api";
import { READ, WRITE, readOnly, tool, write, type McpToolSet } from "../lib/mcpTool";

const trigger = v.union(
  v.literal("tedio"),
  v.literal("estresse"),
  v.literal("anuncio"),
  v.literal("outro"),
);

export const wishTools: McpToolSet = {
  add_wish: tool({
    title: "Registrar vontade de compra",
    description:
      "Põe uma vontade de compra na sala de espera. Prazo pela faixa do valor: até R$ 100 → 24h; até R$ 500 → 72h; acima → 7 dias. Gatilho: tedio, estresse, anuncio ou outro (pergunte se não souber). Link vai na nota.",
    args: {
      name: v.string(),
      amount: v.number(),
      trigger,
      note: v.optional(v.string()),
    },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.wishes.mcpAddWish, { userId: user.userId, ...args }),
  }),
  list_wishes: tool({
    title: "Sala de espera",
    description:
      "Lista as vontades aguardando (com quando liberam), as vencidas que pedem decisão, as resolvidas recentes e os pergaminhos livres.",
    args: {},
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.wishes.mcpListWishes, { userId: user.userId }),
  }),
  decide_wish: tool({
    title: "Decidir vontade vencida",
    description:
      "Decide uma vontade (nome ou id). buy = ainda quero: lança a despesa paga hoje, sem punição. give_up = desisti: sugere transferir o valor inteiro para o pote da vez (mínimo 10%). scroll = usa um pergaminho (nome ou id em scroll) e libera na hora, mesmo antes do prazo. buy e give_up só valem depois do prazo. Confirme a decisão com o usuário antes.",
    args: {
      wish: v.string(),
      decision: v.union(v.literal("buy"), v.literal("give_up"), v.literal("scroll")),
      scroll: v.optional(v.string()),
    },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.wishes.mcpDecideWish, { userId: user.userId, ...args }),
  }),
  confirm_transfer: tool({
    title: "Confirmar transferência para o pote",
    description:
      "Confirma que o usuário transferiu para a caixinha real (transfer = nome da vontade ou id). amount em reais; sem amount vale o valor inteiro. Mínimo de 10% do valor da vontade. Só chame depois que ele disser que transferiu.",
    args: { transfer: v.string(), amount: v.optional(v.number()) },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.wishes.mcpConfirmTransfer, {
        userId: user.userId,
        ...args,
      }),
  }),
  redirect_transfer: tool({
    title: "Trocar o pote da transferência",
    description:
      "Troca o pote de destino de uma transferência ainda não confirmada (transfer e pot por nome ou id).",
    args: { transfer: v.string(), pot: v.string() },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.wishes.mcpRedirectTransfer, {
        userId: user.userId,
        ...args,
      }),
  }),
  list_pending_transfers: tool({
    title: "Transferências pendentes",
    description:
      "Lista as transferências sugeridas que esperam confirmação (vontade, pote, valor sugerido e mínimo) e os potes que podem receber.",
    args: {},
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.wishes.mcpListPendingTransfers, { userId: user.userId }),
  }),
};
