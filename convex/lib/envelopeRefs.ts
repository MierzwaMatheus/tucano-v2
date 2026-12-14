import { ConvexError } from "convex/values";
import type { DatabaseReader } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import type {
  EnvelopeDetail,
  EnvelopeTransaction,
  EnvelopeView,
  TypeYearSummary,
  YearSummary,
} from "../envelopes";
import { formatDate, normalizeText, pickOne, toReais, transactionView } from "./mcpHelpers";

const ENVELOPE_SCAN_LIMIT = 500;
const TYPE_SCAN_LIMIT = 200;

export async function resolveEnvelopeRef(
  db: DatabaseReader,
  userId: Id<"users">,
  ref: string,
): Promise<Doc<"envelopes">> {
  const byId = db.normalizeId("envelopes", ref);
  if (byId) {
    const found = await db.get(byId);
    if (found && found.userId === userId) return found;
  }
  const open = await db
    .query("envelopes")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "open"))
    .take(ENVELOPE_SCAN_LIMIT);
  const wanted = normalizeText(ref);
  if (open.some((e) => normalizeText(e.name).includes(wanted))) {
    return pickOne(open, ref, "Envelope", (e) => e.name);
  }
  const closed = await db
    .query("envelopes")
    .withIndex("by_user_status", (q) => q.eq("userId", userId).eq("status", "closed"))
    .take(ENVELOPE_SCAN_LIMIT);
  return pickOne([...open, ...closed], ref, "Envelope", (e) => e.name);
}

export async function resolveOpenEnvelopeRef(
  db: DatabaseReader,
  userId: Id<"users">,
  ref: string,
): Promise<Doc<"envelopes">> {
  const envelope = await resolveEnvelopeRef(db, userId, ref);
  if (envelope.status === "closed") {
    throw new ConvexError(
      `O envelope "${envelope.name}" está fechado. Nada foi gravado. Reabra-o antes (manage_envelope, action reopen).`,
    );
  }
  return envelope;
}

export async function resolveEnvelopeTypeRef(
  db: DatabaseReader,
  userId: Id<"users">,
  ref: string,
): Promise<Doc<"envelopeTypes">> {
  const types = await db
    .query("envelopeTypes")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(TYPE_SCAN_LIMIT);
  return pickOne(types, ref, "Tipo de envelope", (t) => t.name);
}

export async function findTypeByNormalizedName(
  db: DatabaseReader,
  userId: Id<"users">,
  name: string,
): Promise<Doc<"envelopeTypes"> | null> {
  const types = await db
    .query("envelopeTypes")
    .withIndex("by_user", (q) => q.eq("userId", userId))
    .take(TYPE_SCAN_LIMIT);
  const wanted = normalizeText(name);
  return types.find((t) => normalizeText(t.name) === wanted) ?? null;
}

export function envelopeForAgent(e: EnvelopeView) {
  return {
    id: e._id,
    name: e.name,
    description: e.description,
    type: e.typeName,
    date: formatDate(e.date),
    year: e.year,
    status: e.status === "open" ? "aberto" : "fechado",
    transactionCount: e.transactionCount,
    pendingCount: e.pendingCount,
    expenses: toReais(e.expenseCents),
    income: toReais(e.incomeCents),
    net: toReais(e.netCents),
    pending: toReais(e.pendingCents),
  };
}

function envelopeTransactionForAgent(tx: EnvelopeTransaction) {
  return transactionView(tx, {
    category: tx.category?.name,
    card: tx.creditCard?.name,
    contact: tx.contact?.name,
  });
}

export function envelopeDetailForAgent(detail: EnvelopeDetail) {
  return {
    ...envelopeForAgent(detail.envelope),
    transactions: detail.transactions.map(envelopeTransactionForAgent),
    pendingTransactions: detail.pending.map(envelopeTransactionForAgent),
  };
}

function typeSummaryForAgent(s: TypeYearSummary) {
  return {
    type: s.typeName,
    typeId: s.typeId,
    archived: s.isArchived,
    envelopeCount: s.envelopeCount,
    total: toReais(s.netCents),
    average: toReais(s.averageNetCents),
    openCount: s.openCount,
    largest: s.largest
      ? {
          id: s.largest.envelopeId,
          name: s.largest.name,
          date: formatDate(s.largest.date),
          net: toReais(s.largest.netCents),
        }
      : null,
  };
}

export function yearSummaryForAgent(s: YearSummary) {
  return {
    year: s.year,
    envelopeCount: s.envelopeCount,
    total: toReais(s.netCents),
    openCount: s.openCount,
    types: s.types.map(typeSummaryForAgent),
  };
}
