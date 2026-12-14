import { ConvexError, v, type ObjectType } from "convex/values";
import {
  mutation,
  query,
  type DatabaseReader,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { partsInSaoPaulo } from "./lib/mcpHelpers";
import { getOwned, requireUserId } from "./lib/ownership";

const TYPE_LIMIT = 200;
const ENVELOPE_LIMIT = 500;
const ENVELOPE_TX_LIMIT = 1000;
const GROUP_LIMIT = 240;
const LINK_BATCH_LIMIT = 200;
const NAME_MAX = 80;
const DESCRIPTION_MAX = 500;

const ENVELOPE_NOT_FOUND = "Envelope não encontrado";
const TYPE_NOT_FOUND = "Tipo de envelope não encontrado";
const TX_NOT_FOUND = "Lançamento não encontrado";

export interface EnvelopeTotals {
  expenseCents: number;
  incomeCents: number;
  netCents: number;
  pendingCents: number;
}

export interface EnvelopeTypeView {
  _id: Id<"envelopeTypes">;
  name: string;
  isArchived: boolean;
  createdAt: number;
}

export interface EnvelopeView extends EnvelopeTotals {
  _id: Id<"envelopes">;
  name: string;
  description?: string;
  typeId: Id<"envelopeTypes">;
  typeName: string;
  date: number;
  year: number;
  status: Doc<"envelopes">["status"];
  closedAt?: number;
  transactionCount: number;
  pendingCount: number;
}

export interface EnvelopeTransaction extends Doc<"transactions"> {
  category: Doc<"categories"> | null;
  creditCard: Doc<"creditCards"> | null;
  contact: Doc<"contacts"> | null;
}

export interface EnvelopeDetail {
  envelope: EnvelopeView;
  totals: EnvelopeTotals;
  transactions: EnvelopeTransaction[];
  pending: EnvelopeTransaction[];
}

export interface LargestEnvelope {
  envelopeId: Id<"envelopes">;
  name: string;
  date: number;
  netCents: number;
}

export interface TypeYearSummary {
  typeId: Id<"envelopeTypes">;
  typeName: string;
  isArchived: boolean;
  envelopeCount: number;
  netCents: number;
  averageNetCents: number;
  openCount: number;
  largest: LargestEnvelope | null;
}

export interface YearSummary {
  year: number;
  envelopeCount: number;
  netCents: number;
  openCount: number;
  types: TypeYearSummary[];
}

export interface LinkResult {
  linked: number;
  moved: number;
}

export function envelopeYear(date: number): number {
  return partsInSaoPaulo(date).year;
}

export function computeTotals(txs: Doc<"transactions">[]): EnvelopeTotals {
  let expenseCents = 0;
  let incomeCents = 0;
  let pendingCents = 0;
  for (const tx of txs) {
    if (tx.type === "income") incomeCents += tx.amountCents;
    else expenseCents += tx.amountCents;
    if (tx.status === "pending") {
      pendingCents += tx.type === "income" ? -tx.amountCents : tx.amountCents;
    }
  }
  return { expenseCents, incomeCents, netCents: expenseCents - incomeCents, pendingCents };
}

function cleanName(name: string, label: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new ConvexError(`${label} não pode ficar vazio.`);
  if (trimmed.length > NAME_MAX) {
    throw new ConvexError(`${label} pode ter no máximo ${NAME_MAX} caracteres.`);
  }
  return trimmed;
}

function cleanDescription(description: string | undefined): string | undefined {
  const trimmed = description?.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > DESCRIPTION_MAX) {
    throw new ConvexError(`A descrição pode ter no máximo ${DESCRIPTION_MAX} caracteres.`);
  }
  return trimmed;
}

async function findTypeByName(
  db: DatabaseReader,
  userId: Id<"users">,
  name: string,
): Promise<Doc<"envelopeTypes"> | null> {
  return await db
    .query("envelopeTypes")
    .withIndex("by_user_name", (q) =>
      q.eq("userId", userId).eq("nameLower", name.toLowerCase()),
    )
    .first();
}

async function envelopeTransactions(
  db: DatabaseReader,
  envelopeId: Id<"envelopes">,
): Promise<Doc<"transactions">[]> {
  return await db
    .query("transactions")
    .withIndex("by_envelope", (q) => q.eq("envelopeId", envelopeId))
    .take(ENVELOPE_TX_LIMIT);
}

async function installmentSiblings(
  db: DatabaseReader,
  userId: Id<"users">,
  tx: Doc<"transactions">,
): Promise<Doc<"transactions">[]> {
  const groupId = tx.installmentGroupId;
  if (!groupId) return [tx];
  const siblings = await db
    .query("transactions")
    .withIndex("by_installment_group", (q) => q.eq("installmentGroupId", groupId))
    .take(GROUP_LIMIT);
  return siblings.filter((t) => t.userId === userId);
}

async function toView(
  db: DatabaseReader,
  envelope: Doc<"envelopes">,
  txs?: Doc<"transactions">[],
): Promise<EnvelopeView> {
  const linked = txs ?? (await envelopeTransactions(db, envelope._id));
  const type = await db.get(envelope.typeId);
  return {
    _id: envelope._id,
    name: envelope.name,
    description: envelope.description,
    typeId: envelope.typeId,
    typeName: type?.name ?? "",
    date: envelope.date,
    year: envelope.year,
    status: envelope.status,
    closedAt: envelope.closedAt,
    transactionCount: linked.length,
    pendingCount: linked.filter((t) => t.status === "pending").length,
    ...computeTotals(linked),
  };
}

function byDateDesc(a: EnvelopeView, b: EnvelopeView): number {
  return b.date - a.date || b._id.localeCompare(a._id);
}

export const listTypesArgs = { includeArchived: v.optional(v.boolean()) };

export async function listTypesForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: ObjectType<typeof listTypesArgs>,
): Promise<EnvelopeTypeView[]> {
  const types = await ctx.db
    .query("envelopeTypes")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(TYPE_LIMIT);
  return types
    .filter((t) => args.includeArchived || !t.isArchived)
    .map((t) => ({ _id: t._id, name: t.name, isArchived: t.isArchived, createdAt: t.createdAt }))
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}

export const createTypeArgs = { name: v.string() };

export async function createTypeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof createTypeArgs>,
): Promise<Id<"envelopeTypes">> {
  const name = cleanName(args.name, "O nome do tipo");
  if (await findTypeByName(ctx.db, userId, name)) {
    throw new ConvexError(`Já existe um tipo de envelope chamado "${name}".`);
  }
  return await ctx.db.insert("envelopeTypes", {
    userId,
    name,
    nameLower: name.toLowerCase(),
    isArchived: false,
    createdAt: Date.now(),
  });
}

export const updateTypeArgs = {
  typeId: v.id("envelopeTypes"),
  name: v.optional(v.string()),
  isArchived: v.optional(v.boolean()),
};

export async function updateTypeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof updateTypeArgs>,
): Promise<void> {
  await getOwned(ctx.db, args.typeId, userId, TYPE_NOT_FOUND);
  const patch: Partial<Doc<"envelopeTypes">> = {};
  if (args.name !== undefined) {
    const name = cleanName(args.name, "O nome do tipo");
    const existing = await findTypeByName(ctx.db, userId, name);
    if (existing && existing._id !== args.typeId) {
      throw new ConvexError(`Já existe um tipo de envelope chamado "${name}".`);
    }
    patch.name = name;
    patch.nameLower = name.toLowerCase();
  }
  if (args.isArchived !== undefined) patch.isArchived = args.isArchived;
  await ctx.db.patch(args.typeId, patch);
}

interface TypeRef {
  typeId?: Id<"envelopeTypes">;
  typeName?: string;
}

export async function resolveTypeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  ref: TypeRef,
): Promise<Id<"envelopeTypes">> {
  if (ref.typeId) {
    const type = await getOwned(ctx.db, ref.typeId, userId, TYPE_NOT_FOUND);
    if (type.isArchived) {
      throw new ConvexError(`O tipo "${type.name}" está arquivado. Reative-o ou escolha outro.`);
    }
    return type._id;
  }
  if (ref.typeName !== undefined) {
    const name = cleanName(ref.typeName, "O nome do tipo");
    const existing = await findTypeByName(ctx.db, userId, name);
    if (existing) {
      if (existing.isArchived) await ctx.db.patch(existing._id, { isArchived: false });
      return existing._id;
    }
    return await createTypeForUser(ctx, userId, { name });
  }
  throw new ConvexError("Informe o tipo do envelope.");
}

export const createEnvelopeArgs = {
  name: v.string(),
  description: v.optional(v.string()),
  typeId: v.optional(v.id("envelopeTypes")),
  typeName: v.optional(v.string()),
  date: v.number(),
  transactionIds: v.optional(v.array(v.id("transactions"))),
};

export async function createEnvelopeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof createEnvelopeArgs>,
): Promise<Id<"envelopes">> {
  const name = cleanName(args.name, "O nome do envelope");
  const typeId = await resolveTypeForUser(ctx, userId, args);
  const now = Date.now();
  const envelopeId = await ctx.db.insert("envelopes", {
    userId,
    typeId,
    name,
    description: cleanDescription(args.description),
    date: args.date,
    year: envelopeYear(args.date),
    status: "open",
    createdAt: now,
    updatedAt: now,
  });
  if (args.transactionIds?.length) {
    await addTransactionsForUser(ctx, userId, {
      envelopeId,
      transactionIds: args.transactionIds,
    });
  }
  return envelopeId;
}

export const updateEnvelopeArgs = {
  envelopeId: v.id("envelopes"),
  name: v.optional(v.string()),
  description: v.optional(v.union(v.string(), v.null())),
  typeId: v.optional(v.id("envelopeTypes")),
  typeName: v.optional(v.string()),
  date: v.optional(v.number()),
};

export async function updateEnvelopeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof updateEnvelopeArgs>,
): Promise<void> {
  await getOwned(ctx.db, args.envelopeId, userId, ENVELOPE_NOT_FOUND);
  const patch: Partial<Doc<"envelopes">> = { updatedAt: Date.now() };
  if (args.name !== undefined) patch.name = cleanName(args.name, "O nome do envelope");
  if (args.description !== undefined) {
    patch.description = cleanDescription(args.description ?? undefined);
  }
  if (args.typeId !== undefined || args.typeName !== undefined) {
    patch.typeId = await resolveTypeForUser(ctx, userId, args);
  }
  if (args.date !== undefined) {
    patch.date = args.date;
    patch.year = envelopeYear(args.date);
  }
  await ctx.db.patch(args.envelopeId, patch);
}

export const envelopeIdArgs = { envelopeId: v.id("envelopes") };

export async function closeEnvelopeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof envelopeIdArgs>,
): Promise<void> {
  await getOwned(ctx.db, args.envelopeId, userId, ENVELOPE_NOT_FOUND);
  const now = Date.now();
  await ctx.db.patch(args.envelopeId, { status: "closed", closedAt: now, updatedAt: now });
}

export async function reopenEnvelopeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof envelopeIdArgs>,
): Promise<void> {
  await getOwned(ctx.db, args.envelopeId, userId, ENVELOPE_NOT_FOUND);
  await ctx.db.patch(args.envelopeId, {
    status: "open",
    closedAt: undefined,
    updatedAt: Date.now(),
  });
}

export async function removeEnvelopeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof envelopeIdArgs>,
): Promise<{ unlinked: number }> {
  await getOwned(ctx.db, args.envelopeId, userId, ENVELOPE_NOT_FOUND);
  const linked = await envelopeTransactions(ctx.db, args.envelopeId);
  await Promise.all(linked.map((t) => ctx.db.patch(t._id, { envelopeId: undefined })));
  await ctx.db.delete(args.envelopeId);
  return { unlinked: linked.length };
}

export const addTransactionsArgs = {
  envelopeId: v.id("envelopes"),
  transactionIds: v.array(v.id("transactions")),
};

export async function addTransactionsForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof addTransactionsArgs>,
): Promise<LinkResult> {
  await getOwned(ctx.db, args.envelopeId, userId, ENVELOPE_NOT_FOUND);
  if (args.transactionIds.length > LINK_BATCH_LIMIT) {
    throw new ConvexError(`Vincule no máximo ${LINK_BATCH_LIMIT} lançamentos por vez.`);
  }
  const chosen = await Promise.all(
    args.transactionIds.map((id) => getOwned(ctx.db, id, userId, TX_NOT_FOUND)),
  );
  const targets = new Map<Id<"transactions">, Doc<"transactions">>();
  for (const tx of chosen) {
    for (const t of await installmentSiblings(ctx.db, userId, tx)) targets.set(t._id, t);
  }
  let moved = 0;
  const writes: Promise<void>[] = [];
  for (const t of targets.values()) {
    if (t.envelopeId === args.envelopeId) continue;
    if (t.envelopeId) moved++;
    writes.push(ctx.db.patch(t._id, { envelopeId: args.envelopeId }));
  }
  await Promise.all(writes);
  await ctx.db.patch(args.envelopeId, { updatedAt: Date.now() });
  return { linked: targets.size, moved };
}

export const removeTransactionArgs = { transactionId: v.id("transactions") };

export async function removeTransactionForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  args: ObjectType<typeof removeTransactionArgs>,
): Promise<{ unlinked: number }> {
  const tx = await getOwned(ctx.db, args.transactionId, userId, TX_NOT_FOUND);
  const targets = (await installmentSiblings(ctx.db, userId, tx)).filter((t) => t.envelopeId);
  await Promise.all(targets.map((t) => ctx.db.patch(t._id, { envelopeId: undefined })));
  return { unlinked: targets.length };
}

export async function getEnvelopeForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: ObjectType<typeof envelopeIdArgs>,
): Promise<EnvelopeDetail> {
  const envelope = await getOwned(ctx.db, args.envelopeId, userId, ENVELOPE_NOT_FOUND);
  const linked = await envelopeTransactions(ctx.db, envelope._id);
  const sorted = [...linked].sort(
    (a, b) =>
      a.date - b.date ||
      a.competenceYear * 12 + a.competenceMonth - (b.competenceYear * 12 + b.competenceMonth) ||
      (a.installmentNumber ?? 0) - (b.installmentNumber ?? 0),
  );
  const transactions = await Promise.all(
    sorted.map(async (tx) => ({
      ...tx,
      category: tx.categoryId ? await ctx.db.get(tx.categoryId) : null,
      creditCard: tx.creditCardId ? await ctx.db.get(tx.creditCardId) : null,
      contact: tx.contactId ? await ctx.db.get(tx.contactId) : null,
    })),
  );
  return {
    envelope: await toView(ctx.db, envelope, linked),
    totals: computeTotals(linked),
    transactions,
    pending: transactions.filter((t) => t.status === "pending"),
  };
}

export async function listOpenEnvelopesForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
): Promise<EnvelopeView[]> {
  const envelopes = await ctx.db
    .query("envelopes")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "open"))
    .take(ENVELOPE_LIMIT);
  const views = await Promise.all(envelopes.map((e) => toView(ctx.db, e)));
  return views.sort(byDateDesc);
}

export const yearArgs = { year: v.number() };

async function envelopesOfYear(
  db: DatabaseReader,
  userId: Id<"users">,
  year: number,
): Promise<Doc<"envelopes">[]> {
  return await db
    .query("envelopes")
    .withIndex("by_user_year_date", (q) => q.eq("userId", userId).eq("year", year))
    .order("desc")
    .take(ENVELOPE_LIMIT);
}

export async function listEnvelopesByYearForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: ObjectType<typeof yearArgs>,
): Promise<EnvelopeView[]> {
  const envelopes = await envelopesOfYear(ctx.db, userId, args.year);
  const views = await Promise.all(envelopes.map((e) => toView(ctx.db, e)));
  return views.sort(byDateDesc);
}

export const typeYearArgs = { typeId: v.id("envelopeTypes"), year: v.number() };

export async function listEnvelopesByTypeAndYearForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: ObjectType<typeof typeYearArgs>,
): Promise<EnvelopeView[]> {
  await getOwned(ctx.db, args.typeId, userId, TYPE_NOT_FOUND);
  const envelopes = await ctx.db
    .query("envelopes")
    .withIndex("by_type_year_date", (q) => q.eq("typeId", args.typeId).eq("year", args.year))
    .order("desc")
    .take(ENVELOPE_LIMIT);
  const views = await Promise.all(
    envelopes.filter((e) => e.userId === userId).map((e) => toView(ctx.db, e)),
  );
  return views.sort(byDateDesc);
}

export async function yearSummaryForUser(
  ctx: QueryCtx,
  userId: Id<"users">,
  args: ObjectType<typeof yearArgs>,
): Promise<YearSummary> {
  const views = await listEnvelopesByYearForUser(ctx, userId, args);
  const byType = new Map<Id<"envelopeTypes">, EnvelopeView[]>();
  for (const view of views) {
    byType.set(view.typeId, [...(byType.get(view.typeId) ?? []), view]);
  }
  const types = await Promise.all(
    [...byType.entries()].map(async ([typeId, list]): Promise<TypeYearSummary> => {
      const type = await ctx.db.get(typeId);
      const netCents = list.reduce((sum, e) => sum + e.netCents, 0);
      const largest = list.reduce((max, e) => (e.netCents > max.netCents ? e : max), list[0]);
      return {
        typeId,
        typeName: type?.name ?? "",
        isArchived: type?.isArchived ?? false,
        envelopeCount: list.length,
        netCents,
        averageNetCents: Math.round(netCents / list.length),
        openCount: list.filter((e) => e.status === "open").length,
        largest: {
          envelopeId: largest._id,
          name: largest.name,
          date: largest.date,
          netCents: largest.netCents,
        },
      };
    }),
  );
  types.sort((a, b) => b.netCents - a.netCents || a.typeName.localeCompare(b.typeName, "pt-BR"));
  return {
    year: args.year,
    envelopeCount: views.length,
    netCents: views.reduce((sum, e) => sum + e.netCents, 0),
    openCount: views.filter((e) => e.status === "open").length,
    types,
  };
}

export async function assertEnvelopeForNewTransaction(
  db: DatabaseReader,
  userId: Id<"users">,
  envelopeId: Id<"envelopes">,
  isRecurring: boolean,
): Promise<void> {
  if (isRecurring) {
    throw new ConvexError(
      "Lançamento recorrente não entra em envelope ao ser criado. Crie o lançamento e depois vincule só a ocorrência do evento.",
    );
  }
  await getOwned(db, envelopeId, userId, ENVELOPE_NOT_FOUND);
}

export const listTypes = query({
  args: listTypesArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listTypesForUser(ctx, userId, args);
  },
});

export const createType = mutation({
  args: createTypeArgs,
  handler: async (ctx, args) => await createTypeForUser(ctx, await requireUserId(ctx), args),
});

export const updateType = mutation({
  args: updateTypeArgs,
  handler: async (ctx, args) => await updateTypeForUser(ctx, await requireUserId(ctx), args),
});

export const listOpen = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listOpenEnvelopesForUser(ctx, userId);
  },
});

export const listByYear = query({
  args: yearArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listEnvelopesByYearForUser(ctx, userId, args);
  },
});

export const listByTypeAndYear = query({
  args: typeYearArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return [];
    return await listEnvelopesByTypeAndYearForUser(ctx, userId, args);
  },
});

export const get = query({
  args: envelopeIdArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return await getEnvelopeForUser(ctx, userId, args);
  },
});

export const yearSummary = query({
  args: yearArgs,
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return await yearSummaryForUser(ctx, userId, args);
  },
});

export const create = mutation({
  args: createEnvelopeArgs,
  handler: async (ctx, args) => await createEnvelopeForUser(ctx, await requireUserId(ctx), args),
});

export const update = mutation({
  args: updateEnvelopeArgs,
  handler: async (ctx, args) => await updateEnvelopeForUser(ctx, await requireUserId(ctx), args),
});

export const close = mutation({
  args: envelopeIdArgs,
  handler: async (ctx, args) => await closeEnvelopeForUser(ctx, await requireUserId(ctx), args),
});

export const reopen = mutation({
  args: envelopeIdArgs,
  handler: async (ctx, args) => await reopenEnvelopeForUser(ctx, await requireUserId(ctx), args),
});

export const remove = mutation({
  args: envelopeIdArgs,
  handler: async (ctx, args) => await removeEnvelopeForUser(ctx, await requireUserId(ctx), args),
});

export const addTransactions = mutation({
  args: addTransactionsArgs,
  handler: async (ctx, args) => await addTransactionsForUser(ctx, await requireUserId(ctx), args),
});

export const removeTransaction = mutation({
  args: removeTransactionArgs,
  handler: async (ctx, args) =>
    await removeTransactionForUser(ctx, await requireUserId(ctx), args),
});
