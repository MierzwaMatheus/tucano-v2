import { v } from "convex/values";
import { internal } from "../_generated/api";
import {
  READ,
  WRITE,
  destructive,
  readOnly,
  tool,
  write,
  type McpToolSet,
} from "../lib/mcpTool";

const from = v.optional(v.string());
const FROM_RULE =
  "from = mês AAAA-MM a partir do qual vale (padrão: mês atual). Mês já pago nunca muda.";

export const recurringTools: McpToolSet = {
  list_recurring: tool({
    title: "Assinaturas e contas fixas",
    description:
      "Lista as recorrências (assinaturas, contas fixas e receitas mensais) com valor, próximo vencimento, cartão e situação, e o total por mês e por ano de assinaturas (subscriptions), contas fixas (fixedBills), todas as despesas (expenses) e receitas (income). Só as ativas entram nos totais. includeCancelled traz também as canceladas e encerradas. Valores em reais.",
    args: { includeCancelled: v.optional(v.boolean()) },
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, args, user) =>
      ctx.runQuery(internal.mcpRecurring.handlers.mcpListRecurring, {
        userId: user.userId,
        ...args,
      }),
  }),
  get_recurring: tool({
    title: "Detalhes da recorrência",
    description:
      "Uma recorrência (id ou nome) com o histórico de reajustes e mudanças (history) e os meses lançados (occurrences). Para uma cancelada, use o id. Valores em reais.",
    args: { recurring: v.string() },
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, args, user) =>
      ctx.runQuery(internal.mcpRecurring.handlers.mcpGetRecurring, {
        userId: user.userId,
        ...args,
      }),
  }),
  create_recurring: tool({
    title: "Criar recorrência",
    description:
      "Cadastra uma assinatura (subscription true), conta fixa ou receita mensal. date = data da primeira cobrança AAAA-MM-DD (padrão hoje); o dia dela vira o dia de todo mês. No cartão, cada cobrança cai na fatura certa pelo fechamento. end = último mês AAAA-MM; sem end, segue até cancelar. paid marca o primeiro mês como pago. Olhe list_recurring antes para não repetir uma que já existe. Valor em reais.",
    args: {
      type: v.union(v.literal("despesa"), v.literal("receita")),
      name: v.string(),
      amount: v.number(),
      date: v.optional(v.string()),
      card: v.optional(v.string()),
      category: v.optional(v.string()),
      contact: v.optional(v.string()),
      description: v.optional(v.string()),
      subscription: v.optional(v.boolean()),
      inStats: v.optional(v.boolean()),
      paid: v.optional(v.boolean()),
      end: v.optional(v.string()),
    },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpRecurring.handlers.mcpCreateRecurring, {
        userId: user.userId,
        ...args,
      }),
  }),
  update_recurring: tool({
    title: "Alterar recorrência",
    description: `Altera uma recorrência (id ou nome) de um mês em diante: valor (reajuste), dia da cobrança, cartão, nome, categoria, contato, descrição ou último mês (end AAAA-MM). "nenhum" em card, category, contact ou end tira o que havia; end "nenhum" faz seguir sem fim. ${FROM_RULE} Mês editado à parte também não muda. Trocar de cartão recalcula a fatura e o vencimento dos meses pendentes. Valor em reais.`,
    args: {
      recurring: v.string(),
      from,
      name: v.optional(v.string()),
      amount: v.optional(v.number()),
      dueDay: v.optional(v.number()),
      card: v.optional(v.string()),
      category: v.optional(v.string()),
      contact: v.optional(v.string()),
      description: v.optional(v.string()),
      subscription: v.optional(v.boolean()),
      inStats: v.optional(v.boolean()),
      end: v.optional(v.string()),
    },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpRecurring.handlers.mcpUpdateRecurring, {
        userId: user.userId,
        ...args,
      }),
  }),
  pause_recurring: tool({
    title: "Pausar recorrência",
    description: `Pausa uma recorrência: apaga os meses pendentes a partir de from e para de lançar até resume_recurring. ${FROM_RULE} Confirme antes.`,
    args: { recurring: v.string(), from },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpRecurring.handlers.mcpPauseRecurring, {
        userId: user.userId,
        ...args,
      }),
  }),
  resume_recurring: tool({
    title: "Retomar recorrência",
    description:
      "Retoma uma recorrência pausada e volta a lançar a partir de from (mês AAAA-MM, padrão: mês atual).",
    args: { recurring: v.string(), from },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpRecurring.handlers.mcpResumeRecurring, {
        userId: user.userId,
        ...args,
      }),
  }),
  cancel_recurring: tool({
    title: "Cancelar recorrência",
    description: `Cancela de vez uma recorrência: apaga os meses pendentes a partir de from. Não dá para desfazer (é preciso cadastrar de novo). ${FROM_RULE} Confirme antes.`,
    args: { recurring: v.string(), from },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpRecurring.handlers.mcpCancelRecurring, {
        userId: user.userId,
        ...args,
      }),
  }),
};
