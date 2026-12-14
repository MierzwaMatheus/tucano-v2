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

export const ENVELOPE_RULE =
  "Regra: nenhum lançamento entra num envelope sozinho. Só vincule quando o usuário citar o envelope; se o gasto parecer de um envelope ABERTO (compare nome, descrição, tipo e data em list_envelopes), SUGIRA (\"Isso parece da Saída 13/12, acrescento no envelope?\") e só vincule depois do sim.";

const month = v.optional(v.string());

export const envelopeTools: McpToolSet = {
  manage_envelope: tool({
    title: "Criar, editar, fechar, reabrir ou apagar envelope",
    description: `Envelope agrupa os lançamentos de um mesmo evento (ex. "Saída 13/12", "Natal em família"), com um tipo (ex. "Saída com amigos") para somar e tirar a média no ano. action: create (name, type obrigatórios; type é o NOME do tipo e o tipo é criado se não existir; date AAAA-MM-DD, sem data vale hoje; description opcional; transactions opcional = lançamentos a vincular, por id ou nome, com month AAAA-MM para achar por nome), update (envelope + name, description, type, date; description vazia limpa), close, reopen ou delete (envelope por id ou nome). Apagar só desvincula os lançamentos, que continuam existindo: confirme antes. ${ENVELOPE_RULE} Não invente nome nem tipo: pergunte o que faltar.`,
    args: {
      action: v.union(
        v.literal("create"),
        v.literal("update"),
        v.literal("close"),
        v.literal("reopen"),
        v.literal("delete"),
      ),
      envelope: v.optional(v.string()),
      name: v.optional(v.string()),
      description: v.optional(v.string()),
      type: v.optional(v.string()),
      date: v.optional(v.string()),
      transactions: v.optional(v.array(v.string())),
      month,
    },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpEnvelopes.handlers.mcpManageEnvelope, {
        userId: user.userId,
        ...args,
      }),
  }),
  list_envelopes: tool({
    title: "Listar envelopes",
    description: `Sem parâmetros: os envelopes ABERTOS (podem ser vários ao mesmo tempo), com nome, descrição, tipo, data e totais. Chame antes de lançar um gasto para ver se ele parece de algum envelope aberto. Com year: os do ano. Com type (nome ou id) e year (padrão: ano atual): os daquele tipo no ano. Valores em reais; líquido = despesas menos receitas. ${ENVELOPE_RULE}`,
    args: { year: v.optional(v.number()), type: v.optional(v.string()) },
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, args, user) =>
      ctx.runQuery(internal.mcpEnvelopes.handlers.mcpListEnvelopes, {
        userId: user.userId,
        ...args,
      }),
  }),
  get_envelope: tool({
    title: "Detalhes do envelope",
    description:
      "Um envelope (id ou nome) com os lançamentos, total bruto (expenses), receitas (income), líquido (net = despesas menos receitas) e as pendências (pending e pendingTransactions). Parcelado aparece com todas as parcelas.",
    args: { envelope: v.string() },
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, args, user) =>
      ctx.runQuery(internal.mcpEnvelopes.handlers.mcpGetEnvelope, {
        userId: user.userId,
        ...args,
      }),
  }),
  link_transactions: tool({
    title: "Pôr lançamentos num envelope",
    description: `Vincula lançamentos existentes (transactions, por id ou nome, com month AAAA-MM para achar por nome) a um envelope (id ou nome). Lançamento parcelado entra inteiro, com todas as parcelas; o que já estava em outro envelope muda para este. ${ENVELOPE_RULE}`,
    args: { envelope: v.string(), transactions: v.array(v.string()), month },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpEnvelopes.handlers.mcpLinkTransactions, {
        userId: user.userId,
        ...args,
      }),
  }),
  unlink_transaction: tool({
    title: "Tirar lançamento do envelope",
    description:
      "Tira um lançamento (id ou nome, com month AAAA-MM para achar por nome) do envelope em que está. Parcelado sai inteiro. O lançamento continua existindo.",
    args: { transaction: v.string(), month },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpEnvelopes.handlers.mcpUnlinkTransaction, {
        userId: user.userId,
        ...args,
      }),
  }),
  get_envelope_summary: tool({
    title: "Resumo anual dos envelopes",
    description:
      "Resumo do ano (year, padrão o atual) por tipo de envelope: quantidade, total líquido, média por envelope, o maior envelope e quantos estão abertos. Valores em reais.",
    args: { year: v.optional(v.number()) },
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, args, user) =>
      ctx.runQuery(internal.mcpEnvelopes.handlers.mcpYearSummary, {
        userId: user.userId,
        ...args,
      }),
  }),
  manage_envelope_type: tool({
    title: "Tipos de envelope",
    description:
      "Tipos de envelope (ex. Saída com amigos, Viagem). action: list (includeArchived mostra os arquivados), create (name), rename (type + name), archive ou reactivate (type, por id ou nome). Arquivar: confirme antes; envelopes já criados continuam com o tipo.",
    args: {
      action: v.union(
        v.literal("list"),
        v.literal("create"),
        v.literal("rename"),
        v.literal("archive"),
        v.literal("reactivate"),
      ),
      type: v.optional(v.string()),
      name: v.optional(v.string()),
      includeArchived: v.optional(v.boolean()),
    },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpEnvelopes.handlers.mcpManageEnvelopeType, {
        userId: user.userId,
        ...args,
      }),
  }),
};
