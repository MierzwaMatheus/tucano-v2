import { ConvexError, v } from "convex/values";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  addTransactionsForUser,
  closeEnvelopeForUser,
  createEnvelopeForUser,
  getEnvelopeForUser,
  listOpenEnvelopesForUser,
  reopenEnvelopeForUser,
} from "./envelopes";
import {
  findTypeByNormalizedName,
  resolveEnvelopeRef,
  resolveOpenEnvelopeRef,
} from "./lib/envelopeRefs";
import { todayIso, parseDate, partsInSaoPaulo } from "./lib/mcpHelpers";

const LAST_TRANSACTION_WINDOW_MS = 10 * 60 * 1000;
const RECENT_SCAN_LIMIT = 100;

export type EnvelopeOutcome<T> = { ok: true; value: T } | { ok: false; message: string };

async function attempt<T>(work: () => Promise<T>): Promise<EnvelopeOutcome<T>> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof ConvexError) {
      return { ok: false, message: typeof error.data === "string" ? error.data : "Erro." };
    }
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export const listOpenInternal = internalQuery({
  args: { userId: v.id("users") },
  handler: async (ctx, args) => {
    const open = await listOpenEnvelopesForUser(ctx, args.userId);
    return open.map((e) => ({
      id: e._id,
      name: e.name,
      description: e.description ?? null,
      typeName: e.typeName,
      date: e.date,
      netCents: e.netCents,
      transactionCount: e.transactionCount,
    }));
  },
});

export const findOpenInternal = internalQuery({
  args: { userId: v.id("users"), envelopeName: v.string() },
  handler: async (ctx, args) =>
    attempt(async () => {
      const envelope = await resolveOpenEnvelopeRef(ctx.db, args.userId, args.envelopeName);
      return { id: envelope._id, name: envelope.name };
    }),
});

export const createInternal = internalMutation({
  args: {
    userId: v.id("users"),
    name: v.string(),
    typeName: v.string(),
    description: v.optional(v.string()),
    date: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    attempt(async () => {
      const existing = await findTypeByNormalizedName(ctx.db, args.userId, args.typeName);
      await createEnvelopeForUser(ctx, args.userId, {
        name: args.name,
        description: args.description,
        typeName: existing?.name ?? args.typeName,
        date: parseDate(args.date ?? todayIso()).ms,
      });
      return { typeCreated: !existing };
    }),
});

export const showInternal = internalQuery({
  args: { userId: v.id("users"), envelopeName: v.string() },
  handler: async (ctx, args) =>
    attempt(async () => {
      const target = await resolveEnvelopeRef(ctx.db, args.userId, args.envelopeName);
      const detail = await getEnvelopeForUser(ctx, args.userId, { envelopeId: target._id });
      return {
        name: detail.envelope.name,
        typeName: detail.envelope.typeName,
        status: detail.envelope.status,
        expenseCents: detail.totals.expenseCents,
        incomeCents: detail.totals.incomeCents,
        netCents: detail.totals.netCents,
        pendingCents: detail.totals.pendingCents,
        transactionCount: detail.envelope.transactionCount,
        transactions: detail.transactions.map((t) => ({
          name: t.name,
          type: t.type,
          amountCents: t.amountCents,
          installment: t.totalInstallments
            ? `${t.installmentNumber ?? 1}/${t.totalInstallments}`
            : null,
        })),
      };
    }),
});

export const setStatusInternal = internalMutation({
  args: {
    userId: v.id("users"),
    envelopeName: v.string(),
    status: v.union(v.literal("open"), v.literal("closed")),
  },
  handler: async (ctx, args) =>
    attempt(async () => {
      const target = await resolveEnvelopeRef(ctx.db, args.userId, args.envelopeName);
      if (args.status === "closed") {
        await closeEnvelopeForUser(ctx, args.userId, { envelopeId: target._id });
      } else {
        await reopenEnvelopeForUser(ctx, args.userId, { envelopeId: target._id });
      }
      return { name: target.name };
    }),
});

async function latestTransaction(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<Doc<"transactions"> | null> {
  const now = partsInSaoPaulo(Date.now());
  const periods = [-1, 0, 1].map((shift) => {
    const index = now.year * 12 + (now.month - 1) + shift;
    return { year: Math.floor(index / 12), month: (index % 12) + 1 };
  });
  let latest: Doc<"transactions"> | null = null;
  for (const period of periods) {
    const txs = await ctx.db
      .query("transactions")
      .withIndex("by_user_period", (q) =>
        q.eq("userId", userId).eq("competenceYear", period.year).eq("competenceMonth", period.month),
      )
      .order("desc")
      .take(RECENT_SCAN_LIMIT);
    for (const tx of txs) {
      if (!latest || tx.createdAt > latest.createdAt) latest = tx;
    }
  }
  return latest;
}

export const linkLastInternal = internalMutation({
  args: { userId: v.id("users"), envelopeId: v.id("envelopes") },
  handler: async (ctx, args) =>
    attempt(async () => {
      const latest = await latestTransaction(ctx, args.userId);
      if (!latest || Date.now() - latest.createdAt > LAST_TRANSACTION_WINDOW_MS) {
        throw new ConvexError(
          "Não achei um lançamento recente para acrescentar. Lance o gasto de novo citando o envelope.",
        );
      }
      const result = await addTransactionsForUser(ctx, args.userId, {
        envelopeId: args.envelopeId,
        transactionIds: [latest._id],
      });
      return { name: latest.name, linked: result.linked };
    }),
});
