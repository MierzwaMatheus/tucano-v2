import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import {
  addTransactionsForUser,
  closeEnvelopeForUser,
  createEnvelopeForUser,
  createTypeForUser,
  getEnvelopeForUser,
  listEnvelopesByTypeAndYearForUser,
  listEnvelopesByYearForUser,
  listOpenEnvelopesForUser,
  listTypesForUser,
  removeEnvelopeForUser,
  removeTransactionForUser,
  reopenEnvelopeForUser,
  updateEnvelopeForUser,
  updateTypeForUser,
  yearSummaryForUser,
} from "../envelopes";
import {
  envelopeDetailForAgent,
  envelopeForAgent,
  findTypeByNormalizedName,
  resolveEnvelopeRef,
  resolveEnvelopeTypeRef,
  yearSummaryForAgent,
} from "../lib/envelopeRefs";
import { asToolError, parseDate, partsInSaoPaulo } from "../lib/mcpHelpers";
import { resolveTransaction } from "../mcpTools";

const userId = v.id("users");

const vEnvelopeAction = v.union(
  v.literal("create"),
  v.literal("update"),
  v.literal("close"),
  v.literal("reopen"),
  v.literal("delete"),
);

const vTypeAction = v.union(
  v.literal("list"),
  v.literal("create"),
  v.literal("rename"),
  v.literal("archive"),
  v.literal("reactivate"),
);

function currentYear(): number {
  return partsInSaoPaulo(Date.now()).year;
}

function validYear(year: number | undefined): number {
  const value = year ?? currentYear();
  if (!Number.isInteger(value) || value < 2000 || value > 2100) {
    throw new ConvexError(`Ano inválido: ${value}. Use AAAA.`);
  }
  return value;
}

async function resolveTransactionIds(
  ctx: MutationCtx,
  user: Id<"users">,
  refs: string[],
  month: string | undefined,
): Promise<Id<"transactions">[]> {
  const ids: Id<"transactions">[] = [];
  for (const ref of refs) {
    const tx = await resolveTransaction(ctx.db, user, ref, month);
    ids.push(tx._id);
  }
  return ids;
}

interface TypeChoice {
  typeId?: Id<"envelopeTypes">;
  typeName?: string;
  created: boolean;
}

async function chooseType(
  ctx: MutationCtx,
  user: Id<"users">,
  ref: string,
): Promise<TypeChoice> {
  const byId = ctx.db.normalizeId("envelopeTypes", ref);
  if (byId) {
    const found = await ctx.db.get(byId);
    if (found && found.userId === user) return { typeId: found._id, created: false };
  }
  const existing = await findTypeByNormalizedName(ctx.db, user, ref);
  if (existing) return { typeName: existing.name, created: false };
  return { typeName: ref, created: true };
}

function missing(field: string, action: string): never {
  throw new ConvexError(`Para ${action}, informe ${field}.`);
}

export const mcpManageEnvelope = internalMutation({
  args: {
    userId,
    action: vEnvelopeAction,
    envelope: v.optional(v.string()),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    type: v.optional(v.string()),
    date: v.optional(v.string()),
    transactions: v.optional(v.array(v.string())),
    month: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      if (args.action === "create") {
        if (!args.name) missing("name", "criar o envelope");
        if (!args.type) missing("type (nome do tipo, ex. Saída com amigos)", "criar o envelope");
        const choice = await chooseType(ctx, args.userId, args.type);
        const transactionIds = args.transactions?.length
          ? await resolveTransactionIds(ctx, args.userId, args.transactions, args.month)
          : undefined;
        const envelopeId = await createEnvelopeForUser(ctx, args.userId, {
          name: args.name,
          description: args.description,
          typeId: choice.typeId,
          typeName: choice.typeName,
          date: parseDate(args.date).ms,
          transactionIds,
        });
        const detail = await getEnvelopeForUser(ctx, args.userId, { envelopeId });
        return {
          envelope: envelopeForAgent(detail.envelope),
          typeCreated: choice.created,
          message: `Envelope "${detail.envelope.name}" criado (tipo ${detail.envelope.typeName}${choice.created ? ", tipo novo" : ""}).`,
        };
      }

      if (!args.envelope) missing("envelope (id ou nome)", "esta ação");
      const target: Doc<"envelopes"> = await resolveEnvelopeRef(ctx.db, args.userId, args.envelope);
      const envelopeId = target._id;

      if (args.action === "update") {
        const choice = args.type ? await chooseType(ctx, args.userId, args.type) : undefined;
        await updateEnvelopeForUser(ctx, args.userId, {
          envelopeId,
          name: args.name,
          description: args.description,
          typeId: choice?.typeId,
          typeName: choice?.typeName,
          date: args.date ? parseDate(args.date).ms : undefined,
        });
        const detail = await getEnvelopeForUser(ctx, args.userId, { envelopeId });
        return {
          envelope: envelopeForAgent(detail.envelope),
          typeCreated: choice?.created ?? false,
        };
      }

      if (args.action === "close" || args.action === "reopen") {
        if (args.action === "close") await closeEnvelopeForUser(ctx, args.userId, { envelopeId });
        else await reopenEnvelopeForUser(ctx, args.userId, { envelopeId });
        const detail = await getEnvelopeForUser(ctx, args.userId, { envelopeId });
        return { envelope: envelopeForAgent(detail.envelope) };
      }

      const before = await getEnvelopeForUser(ctx, args.userId, { envelopeId });
      const { unlinked } = await removeEnvelopeForUser(ctx, args.userId, { envelopeId });
      return {
        deleted: envelopeForAgent(before.envelope),
        unlinkedTransactions: unlinked,
        message: `Envelope "${target.name}" apagado. ${unlinked} lançamento(s) foram desvinculados e continuam existindo.`,
      };
    }),
});

export const mcpListEnvelopes = internalQuery({
  args: { userId, year: v.optional(v.number()), type: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      if (args.year === undefined && args.type === undefined) {
        const open = await listOpenEnvelopesForUser(ctx, args.userId);
        return { scope: "abertos", envelopes: open.map(envelopeForAgent) };
      }
      const year = validYear(args.year);
      if (args.type) {
        const type = await resolveEnvelopeTypeRef(ctx.db, args.userId, args.type);
        const list = await listEnvelopesByTypeAndYearForUser(ctx, args.userId, {
          typeId: type._id,
          year,
        });
        return { scope: `tipo ${type.name}, ${year}`, envelopes: list.map(envelopeForAgent) };
      }
      const list = await listEnvelopesByYearForUser(ctx, args.userId, { year });
      return { scope: `ano ${year}`, envelopes: list.map(envelopeForAgent) };
    }),
});

export const mcpGetEnvelope = internalQuery({
  args: { userId, envelope: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const target = await resolveEnvelopeRef(ctx.db, args.userId, args.envelope);
      const detail = await getEnvelopeForUser(ctx, args.userId, { envelopeId: target._id });
      return envelopeDetailForAgent(detail);
    }),
});

export const mcpYearSummary = internalQuery({
  args: { userId, year: v.optional(v.number()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const summary = await yearSummaryForUser(ctx, args.userId, { year: validYear(args.year) });
      return yearSummaryForAgent(summary);
    }),
});

export const mcpLinkTransactions = internalMutation({
  args: {
    userId,
    envelope: v.string(),
    transactions: v.array(v.string()),
    month: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      if (args.transactions.length === 0) missing("transactions", "vincular");
      const target = await resolveEnvelopeRef(ctx.db, args.userId, args.envelope);
      const transactionIds = await resolveTransactionIds(
        ctx,
        args.userId,
        args.transactions,
        args.month,
      );
      const result = await addTransactionsForUser(ctx, args.userId, {
        envelopeId: target._id,
        transactionIds,
      });
      const detail = await getEnvelopeForUser(ctx, args.userId, { envelopeId: target._id });
      return {
        linked: result.linked,
        movedFromOtherEnvelope: result.moved,
        envelope: envelopeForAgent(detail.envelope),
        note: "Lançamento parcelado entra com todas as parcelas.",
      };
    }),
});

export const mcpUnlinkTransaction = internalMutation({
  args: { userId, transaction: v.string(), month: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const tx = await resolveTransaction(ctx.db, args.userId, args.transaction, args.month);
      const { unlinked } = await removeTransactionForUser(ctx, args.userId, {
        transactionId: tx._id,
      });
      return {
        unlinked,
        message: unlinked
          ? `"${tx.name}" saiu do envelope (${unlinked} lançamento(s), parcelado sai inteiro).`
          : `"${tx.name}" não estava em nenhum envelope.`,
      };
    }),
});

export const mcpManageEnvelopeType = internalMutation({
  args: {
    userId,
    action: vTypeAction,
    type: v.optional(v.string()),
    name: v.optional(v.string()),
    includeArchived: v.optional(v.boolean()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      if (args.action === "list") {
        const types = await listTypesForUser(ctx, args.userId, {
          includeArchived: args.includeArchived,
        });
        return types.map((t) => ({ id: t._id, name: t.name, archived: t.isArchived }));
      }
      if (args.action === "create") {
        if (!args.name) missing("name", "criar o tipo");
        const typeId = await createTypeForUser(ctx, args.userId, { name: args.name });
        return { id: typeId, name: args.name.trim(), archived: false };
      }
      if (!args.type) missing("type (id ou nome)", "esta ação");
      const target = await resolveEnvelopeTypeRef(ctx.db, args.userId, args.type);
      if (args.action === "rename") {
        if (!args.name) missing("name", "renomear o tipo");
        await updateTypeForUser(ctx, args.userId, { typeId: target._id, name: args.name });
      } else {
        await updateTypeForUser(ctx, args.userId, {
          typeId: target._id,
          isArchived: args.action === "archive",
        });
      }
      const fresh = await ctx.db.get(target._id);
      return { id: target._id, name: fresh?.name ?? target.name, archived: fresh?.isArchived ?? false };
    }),
});
