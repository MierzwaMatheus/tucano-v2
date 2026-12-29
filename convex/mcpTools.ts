import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  DatabaseReader,
} from "./_generated/server";
import { Doc, Id } from "./_generated/dataModel";
import {
  addTransactionForUser,
  deleteTransactionForUser,
  editTransactionForUser,
  renewRecurringForUser,
  summarizeForUser,
  toggleStatusForUser,
} from "./transactions";
import {
  createCardForUser,
  disableCardForUser,
  enableCardForUser,
  payInvoiceForUser,
  updateCardForUser,
} from "./creditCards";
import {
  getCardSummaryForUser,
  getInvoiceForUser,
  InvoiceSummary,
  listPayableInvoicesForUser,
  summarizeCardsForUser,
  undoInvoicePaymentForUser,
} from "./invoices";
import {
  createCategoryForUser,
  deactivateCategoryForUser,
  updateCategoryForUser,
} from "./categories";
import {
  createContactForUser,
  disableContactForUser,
  listContactsForUser,
  listPendingForUser,
  updateContactForUser,
} from "./contacts";
import {
  completeListForUser,
  createListForUser,
  removeListForUser,
  reopenListForUser,
  updateListForUser,
} from "./shoppingLists";
import {
  addItemForUser,
  deleteItemForUser,
  togglePurchasedForUser,
  updateItemForUser,
} from "./shoppingItems";
import { resolveEnvelopeRef } from "./lib/envelopeRefs";
import { removeCatalogItemForUser } from "./productCatalog";
import { getDashboardDataForUser } from "./dashboard";
import {
  asToolError,
  formatDate,
  formatPeriod,
  meansNone,
  normalizeText,
  parseDate,
  parsePeriod,
  pickOne,
  toCents,
  toReais,
  transactionView,
  TransactionView,
} from "./lib/mcpHelpers";
import {
  buildPixPayload,
  detectPixKeyType,
  normalizePixKey,
  PixKeyType,
  PIX_KEY_LABELS,
} from "./lib/pix";

const userId = v.id("users");

type Db = DatabaseReader;
type UserId = Id<"users">;

async function activeCategories(db: Db, user: UserId) {
  return await db
    .query("categories")
    .withIndex("by_user", (q) => q.eq("userId", user))
    .filter((q) => q.eq(q.field("isActive"), true))
    .collect();
}

async function resolveCategory(
  db: Db,
  user: UserId,
  ref: string,
  kind?: "income" | "expense" | "shopping",
): Promise<Doc<"categories">> {
  const all = await activeCategories(db, user);
  const fitting = kind
    ? all.filter((c) => c.type === kind || c.type === "all")
    : all;
  return pickOne(fitting, ref, "Categoria", (c) => c.name);
}

async function resolveCard(db: Db, user: UserId, ref: string) {
  const cards = await db
    .query("creditCards")
    .withIndex("by_user", (q) => q.eq("userId", user))
    .filter((q) => q.eq(q.field("isEnabled"), true))
    .collect();
  return pickOne(cards, ref, "Cartão", (c) => c.name);
}

async function resolveAnyCard(db: Db, user: UserId, ref: string) {
  const cards = await db
    .query("creditCards")
    .withIndex("by_user", (q) => q.eq("userId", user))
    .collect();
  const wanted = normalizeText(ref);
  const enabled = cards.filter((c) => c.isEnabled);
  const matchesEnabled =
    !cards.some((c) => c._id === ref) &&
    enabled.some((c) => normalizeText(c.name).includes(wanted));
  return pickOne(matchesEnabled ? enabled : cards, ref, "Cartão", (c) => c.name);
}

const INVOICE_STATUS_LABEL = {
  open: "aberta",
  closed: "fechada",
  partial: "parcial",
  paid: "paga",
} as const;

function invoiceView(invoice: InvoiceSummary) {
  return {
    month: formatPeriod(invoice.month, invoice.year),
    status: INVOICE_STATUS_LABEL[invoice.status],
    total: toReais(invoice.totalCents),
    paid: toReais(invoice.paidCents),
    remaining: toReais(invoice.remainingCents),
    closingDate: formatDate(invoice.closingDate),
    dueDate: formatDate(invoice.dueDate),
    overdue: invoice.isOverdue,
  };
}

async function invoicePeriod(
  ctx: { db: Db },
  user: UserId,
  cardId: Id<"creditCards">,
  monthText: string | undefined,
) {
  if (monthText?.trim()) return parsePeriod(monthText);
  const { focus } = await getCardSummaryForUser(ctx, user, { cardId });
  return { month: focus.month, year: focus.year };
}

async function resolveContact(db: Db, user: UserId, ref: string) {
  const contacts = await db
    .query("contacts")
    .withIndex("by_user", (q) => q.eq("userId", user))
    .filter((q) => q.eq(q.field("isActive"), true))
    .collect();
  return pickOne(contacts, ref, "Contato", (c) => c.name);
}

async function resolveList(db: Db, user: UserId, ref: string) {
  const all = await db
    .query("shoppingLists")
    .withIndex("by_user", (q) => q.eq("userId", user))
    .order("desc")
    .collect();
  if (all.some((l) => l._id === ref))
    return pickOne(all, ref, "Lista", (l) => l.name);
  const wanted = normalizeText(ref);
  const active = all.filter((l) => l.status === "active");
  const base = active.some((l) => normalizeText(l.name).includes(wanted))
    ? active
    : all;
  return pickOne(base, ref, "Lista", (l) => l.name);
}

async function listItems(db: Db, listId: Id<"shoppingLists">) {
  return await db
    .query("shoppingItems")
    .withIndex("by_list", (q) => q.eq("listId", listId))
    .collect();
}

async function resolveItem(
  db: Db,
  user: UserId,
  list: Doc<"shoppingLists">,
  ref: string,
) {
  const items = (await listItems(db, list._id)).filter(
    (i) => i.userId === user,
  );
  return pickOne(items, ref, `Item da lista "${list.name}"`, (i) => i.name);
}

async function periodTransactions(
  db: Db,
  user: UserId,
  month: number,
  year: number,
) {
  return await db
    .query("transactions")
    .withIndex("by_user_period", (q) =>
      q
        .eq("userId", user)
        .eq("competenceYear", year)
        .eq("competenceMonth", month),
    )
    .order("desc")
    .collect();
}

export async function resolveTransaction(
  db: Db,
  user: UserId,
  ref: string,
  monthText?: string,
) {
  const byId = db.normalizeId("transactions", ref);
  if (byId) {
    const tx = await db.get(byId);
    if (tx && tx.userId === user) return tx;
  }
  const { month, year } = parsePeriod(monthText);
  const txs = await periodTransactions(db, user, month, year);
  return pickOne(
    txs,
    ref,
    `Lançamento (no mês ${formatPeriod(month, year)})`,
    (t) => t.name,
  );
}

async function viewOf(
  db: Db,
  tx: Doc<"transactions">,
): Promise<TransactionView> {
  const [category, card, contact, envelope] = await Promise.all([
    tx.categoryId ? db.get(tx.categoryId) : null,
    tx.creditCardId ? db.get(tx.creditCardId) : null,
    tx.contactId ? db.get(tx.contactId) : null,
    tx.envelopeId ? db.get(tx.envelopeId) : null,
  ]);
  return transactionView(tx, {
    category: category?.name,
    card: card?.name,
    contact: contact?.name,
    envelope: envelope?.name,
  });
}

async function viewsOf(db: Db, txs: Doc<"transactions">[]) {
  return await Promise.all(txs.map((tx) => viewOf(db, tx)));
}

function renewalHint(month: number, year: number) {
  return `Esta foi a última ocorrência da recorrência (${formatPeriod(month, year)}). Pergunte ao usuário se quer renovar por mais 12 meses (renew_recurring).`;
}

const TYPE_TO_DB = { despesa: "expense", receita: "income" } as const;
const vEntryType = v.union(v.literal("despesa"), v.literal("receita"));
const vPaidStatus = v.union(v.literal("pago"), v.literal("pendente"));

export const monthSummary = internalQuery({
  args: { userId, month: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const period = parsePeriod(args.month);
      const s = await summarizeForUser(ctx, args.userId, period);
      return {
        month: formatPeriod(period.month, period.year),
        income: toReais(s.totalIncome),
        expense: toReais(s.totalExpense),
        received: toReais(s.received),
        paid: toReais(s.paid),
        toReceive: toReais(s.toReceive),
        pending: toReais(s.pending),
        balance: toReais(s.balance),
        forecast: toReais(s.forecast),
      };
    }),
});

export const listTransactions = internalQuery({
  args: {
    userId,
    month: v.optional(v.string()),
    type: v.optional(vEntryType),
    status: v.optional(vPaidStatus),
    text: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const { month, year } = parsePeriod(args.month);
      let txs = await periodTransactions(ctx.db, args.userId, month, year);
      if (args.type) txs = txs.filter((t) => t.type === TYPE_TO_DB[args.type!]);
      if (args.status)
        txs = txs.filter(
          (t) => t.status === (args.status === "pago" ? "paid" : "pending"),
        );
      if (args.text) {
        const wanted = normalizeText(args.text);
        txs = txs.filter((t) => normalizeText(t.name).includes(wanted));
      }
      return {
        month: formatPeriod(month, year),
        transactions: await viewsOf(ctx.db, txs),
      };
    }),
});

export const dashboard = internalQuery({
  args: { userId, month: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(async () =>
      getDashboardDataForUser(ctx, args.userId, parsePeriod(args.month)),
    ),
});

export const listCards = internalQuery({
  args: { userId },
  handler: async (ctx, args) => {
    const cards = await summarizeCardsForUser(ctx, args.userId);
    return {
      cards: cards.map((c) => ({
        id: c._id,
        name: c.name,
        active: c.isEnabled,
        closingDay: c.closingDay,
        paymentDay: c.paymentDay,
        ...(c.creditLimitCents !== null
          ? { limit: toReais(c.creditLimitCents) }
          : {}),
        usedLimit: toReais(c.usedLimitCents),
        ...(c.availableLimitCents !== null
          ? { availableLimit: toReais(c.availableLimitCents) }
          : {}),
        invoiceToWatch: invoiceView(c.focus),
        currentInvoice: invoiceView(c.current),
        nextInvoice: invoiceView(c.next),
        payableInvoices: c.payableCount,
      })),
    };
  },
});

export const invoice = internalQuery({
  args: { userId, card: v.string(), month: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const card = await resolveAnyCard(ctx.db, args.userId, args.card);
      const period = await invoicePeriod(ctx, args.userId, card._id, args.month);
      const found = await getInvoiceForUser(ctx, args.userId, {
        cardId: card._id,
        ...period,
      });
      return {
        card: card.name,
        ...invoiceView(found),
        payments: found.payments.map((p) => ({
          id: p._id,
          amount: toReais(p.amountCents),
          date: formatDate(p.paidAt),
          canUndo: p.canUndo,
        })),
        transactions: await viewsOf(ctx.db, found.items),
      };
    }),
});

export const payableInvoices = internalQuery({
  args: { userId, card: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const cards = args.card
        ? [await resolveAnyCard(ctx.db, args.userId, args.card)]
        : await ctx.db
            .query("creditCards")
            .withIndex("by_user", (q) => q.eq("userId", args.userId))
            .collect();
      const perCard = await Promise.all(
        cards.map(async (card) =>
          (
            await listPayableInvoicesForUser(ctx, args.userId, {
              cardId: card._id,
            })
          ).map((found) => ({ card, found })),
        ),
      );
      const all = perCard
        .flat()
        .sort((a, b) => a.found.dueDate - b.found.dueDate);
      return {
        totalRemaining: toReais(
          all.reduce((sum, { found }) => sum + found.remainingCents, 0),
        ),
        invoices: all.map(({ card, found }) => ({
          card: card.name,
          ...invoiceView(found),
        })),
      };
    }),
});

const CATEGORY_TYPE_LABEL = {
  expense: "despesa",
  income: "receita",
  shopping: "compras",
  all: "todas",
} as const;

export const listCategories = internalQuery({
  args: { userId },
  handler: async (ctx, args) => {
    const cats = await activeCategories(ctx.db, args.userId);
    return {
      categories: cats.map((c) => ({
        id: c._id,
        name: c.name,
        type: CATEGORY_TYPE_LABEL[c.type],
      })),
    };
  },
});

export const listContacts = internalQuery({
  args: { userId },
  handler: async (ctx, args) => {
    const contacts = await listContactsForUser(ctx, args.userId, {});
    return {
      contacts: contacts.map((c) => ({
        id: c._id,
        name: c.name,
        ...(c.pixKey ? { pixKey: c.pixKey } : {}),
        ...(c.pixKeyType ? { pixKeyType: PIX_KEY_LABELS[c.pixKeyType] } : {}),
        pendingExpenses: toReais(c.pendingExpenseCents),
        pendingCount: c.pendingExpenseCount,
      })),
    };
  },
});

export const contactPending = internalQuery({
  args: {
    userId,
    contact: v.string(),
    onlyItems: v.optional(v.array(v.string())),
    exceptItems: v.optional(v.array(v.string())),
    pixDescription: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const contact = await resolveContact(ctx.db, args.userId, args.contact);
      const pending = await listPendingForUser(ctx, args.userId, {
        contactId: contact._id,
      });
      let forPix = pending.expenses;
      if (args.onlyItems?.length) {
        const wanted = args.onlyItems.map(normalizeText);
        forPix = forPix.filter((t) =>
          wanted.some((w) => normalizeText(t.name).includes(w)),
        );
      }
      if (args.exceptItems?.length) {
        const unwanted = args.exceptItems.map(normalizeText);
        forPix = forPix.filter(
          (t) => !unwanted.some((w) => normalizeText(t.name).includes(w)),
        );
      }
      const pixTotal = forPix.reduce((s, t) => s + t.amountCents, 0);
      const result: {
        contact: string;
        pendingExpenses: TransactionView[];
        totalPendingExpenses: number;
        pendingIncomes: TransactionView[];
        totalPendingIncomes: number;
        pix?: { total: number; items: string[]; code: string };
        pixUnavailable?: string;
      } = {
        contact: contact.name,
        pendingExpenses: await viewsOf(ctx.db, pending.expenses),
        totalPendingExpenses: toReais(
          pending.expenses.reduce((s, t) => s + t.amountCents, 0),
        ),
        pendingIncomes: await viewsOf(ctx.db, pending.incomes),
        totalPendingIncomes: toReais(
          pending.incomes.reduce((s, t) => s + t.amountCents, 0),
        ),
      };
      if (!contact.pixKey || !contact.pixKeyType) {
        result.pixUnavailable = "Contato sem chave Pix cadastrada.";
      } else if (pixTotal <= 0) {
        result.pixUnavailable = "Nenhuma despesa pendente para o Pix.";
      } else {
        result.pix = {
          total: toReais(pixTotal),
          items: forPix.map(
            (t) =>
              `${t.name} — R$ ${toReais(t.amountCents).toFixed(2)} (${formatPeriod(t.competenceMonth, t.competenceYear)})`,
          ),
          code: buildPixPayload({
            key: contact.pixKey,
            keyType: contact.pixKeyType,
            name: contact.name,
            amountCents: pixTotal,
            description: args.pixDescription,
          }),
        };
      }
      return result;
    }),
});

function listSummary(l: Doc<"shoppingLists">) {
  return {
    id: l._id,
    name: l.name,
    month: formatPeriod(l.month, l.year),
    status:
      l.status === "completed" ? ("concluída" as const) : ("ativa" as const),
    budget: toReais(l.budgetCents),
    total: toReais(l.totalCents),
  };
}

export const listShoppingLists = internalQuery({
  args: { userId, includeCompleted: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const lists = await ctx.db
      .query("shoppingLists")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .order("desc")
      .collect();
    return {
      lists: lists
        .filter((l) => args.includeCompleted || l.status === "active")
        .map(listSummary),
    };
  },
});

async function listDetail(db: Db, list: Doc<"shoppingLists">) {
  const items = await listItems(db, list._id);
  const categoryNames = new Map<string, string>();
  for (const item of items) {
    if (item.categoryId && !categoryNames.has(item.categoryId)) {
      const cat = await db.get(item.categoryId);
      if (cat) categoryNames.set(item.categoryId, cat.name);
    }
  }
  return {
    ...listSummary(list),
    items: items.map((i) => ({
      id: i._id,
      name: i.name,
      quantity: i.quantity,
      unit: i.unit,
      unitPrice: toReais(i.unitPriceCents),
      total: toReais(i.totalCents),
      purchased: i.isPurchased,
      ...(i.brand ? { brand: i.brand } : {}),
      ...(i.categoryId && categoryNames.has(i.categoryId)
        ? { category: categoryNames.get(i.categoryId)! }
        : {}),
    })),
  };
}

export const getShoppingList = internalQuery({
  args: { userId, list: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () =>
      listDetail(ctx.db, await resolveList(ctx.db, args.userId, args.list)),
    ),
});

export const searchCatalog = internalQuery({
  args: { userId, text: v.optional(v.string()) },
  handler: async (ctx, args) => {
    let products = await ctx.db
      .query("productCatalog")
      .withIndex("by_user", (q) => q.eq("userId", args.userId))
      .collect();
    if (args.text) {
      const wanted = normalizeText(args.text);
      products = products.filter((p) => normalizeText(p.name).includes(wanted));
    }
    return {
      products: products.slice(0, 100).map((p) => ({
        id: p._id,
        name: p.name,
        unit: p.defaultUnit,
        lastPrice: toReais(p.lastPriceCents),
        ...(p.defaultBrand ? { brand: p.defaultBrand } : {}),
      })),
    };
  },
});

export const addTransaction = internalMutation({
  args: {
    userId,
    type: vEntryType,
    name: v.string(),
    amount: v.number(),
    date: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    category: v.optional(v.string()),
    card: v.optional(v.string()),
    installments: v.optional(v.number()),
    recurring: v.optional(v.boolean()),
    subscription: v.optional(v.boolean()),
    paid: v.optional(v.boolean()),
    description: v.optional(v.string()),
    contact: v.optional(v.string()),
    inStats: v.optional(v.boolean()),
    envelope: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const type = TYPE_TO_DB[args.type];
      const amountCents = toCents(args.amount);
      if (amountCents <= 0)
        throw new ConvexError("O valor precisa ser maior que zero.");
      const installments = args.installments ?? 1;
      if (!Number.isInteger(installments) || installments < 1)
        throw new ConvexError(
          "Parcelas precisa ser um número inteiro, 1 ou mais.",
        );
      if (installments > 1 && args.recurring)
        throw new ConvexError("Use parcelas ou recorrente, não os dois.");
      if (args.dueDate && args.card)
        throw new ConvexError("No cartão, o vencimento é o da fatura.");
      const date = parseDate(args.date);
      const card = args.card
        ? await resolveCard(ctx.db, args.userId, args.card)
        : null;
      const category = args.category
        ? await resolveCategory(ctx.db, args.userId, args.category, type)
        : null;
      const contact = args.contact
        ? await resolveContact(ctx.db, args.userId, args.contact)
        : null;
      const envelope = args.envelope
        ? await resolveEnvelopeRef(ctx.db, args.userId, args.envelope)
        : null;
      const isFuture = date.ms > parseDate(undefined).ms;
      const paid = args.paid ?? (!card && !isFuture);

      const created = await addTransactionForUser(ctx, args.userId, {
        type,
        name: args.name,
        amountCents,
        date: date.ms,
        dueDate: args.dueDate ? parseDate(args.dueDate).ms : undefined,
        categoryId: category?._id,
        status: paid ? "paid" : "pending",
        isCredit: !!card,
        creditCardId: card?._id,
        isRecurring: args.recurring ?? false,
        isSubscription: args.subscription || undefined,
        installments,
        includeInStats: args.inStats ?? true,
        description: args.description,
        contactId: contact?._id,
        envelopeId: envelope?._id,
      });

      const isGroup = !!args.recurring || installments > 1;
      const group = isGroup
        ? await ctx.db
            .query("transactions")
            .withIndex(
              args.recurring ? "by_recurring_group" : "by_installment_group",
              (q) =>
                args.recurring
                  ? q.eq("recurringGroupId", created)
                  : q.eq("installmentGroupId", created),
            )
            .collect()
        : [];
      const singleId = isGroup
        ? null
        : ctx.db.normalizeId("transactions", created ?? "");
      const first = isGroup
        ? group.reduce<Doc<"transactions"> | null>(
            (a, b) =>
              !a ||
              b.competenceYear * 12 + b.competenceMonth <
                a.competenceYear * 12 + a.competenceMonth
                ? b
                : a,
            null,
          )
        : singleId
          ? await ctx.db.get(singleId)
          : null;
      if (!first) throw new ConvexError("Lançamento não foi gravado.");

      return {
        first: await viewOf(ctx.db, first),
        totalAmount: toReais(amountCents),
        occurrences: args.recurring ? 12 : installments,
        ...(envelope && envelope.status === "closed"
          ? { warning: `O envelope "${envelope.name}" está fechado.` }
          : {}),
      };
    }),
});

export const editTransaction = internalMutation({
  args: {
    userId,
    transaction: v.string(),
    month: v.optional(v.string()),
    name: v.optional(v.string()),
    amount: v.optional(v.number()),
    description: v.optional(v.string()),
    category: v.optional(v.string()),
    status: v.optional(vPaidStatus),
    inStats: v.optional(v.boolean()),
    contact: v.optional(v.string()),
    date: v.optional(v.string()),
    card: v.optional(v.string()),
    dueDate: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const tx = await resolveTransaction(
        ctx.db,
        args.userId,
        args.transaction,
        args.month,
      );
      const before = await viewOf(ctx.db, tx);
      const category = args.category
        ? await resolveCategory(ctx.db, args.userId, args.category, tx.type)
        : undefined;
      let contactId: Id<"contacts"> | null | undefined;
      if (args.contact !== undefined) {
        contactId = meansNone(args.contact)
          ? null
          : (await resolveContact(ctx.db, args.userId, args.contact))._id;
      }
      let creditCardId: Id<"creditCards"> | null | undefined;
      if (args.card !== undefined) {
        creditCardId = meansNone(args.card)
          ? null
          : (await resolveCard(ctx.db, args.userId, args.card))._id;
      }
      let dueDate: number | null | undefined;
      if (args.dueDate !== undefined) {
        dueDate = meansNone(args.dueDate) ? null : parseDate(args.dueDate).ms;
      }
      const changes = {
        name: args.name,
        amountCents:
          args.amount !== undefined ? toCents(args.amount) : undefined,
        description: args.description,
        categoryId: category?._id,
        status:
          args.status === undefined
            ? undefined
            : args.status === "pago"
              ? ("paid" as const)
              : ("pending" as const),
        includeInStats: args.inStats,
        contactId,
        date: args.date !== undefined ? parseDate(args.date).ms : undefined,
        creditCardId,
        dueDate,
      };
      if (Object.values(changes).every((value) => value === undefined))
        throw new ConvexError("Nada para alterar.");
      await editTransactionForUser(ctx, args.userId, {
        id: tx._id,
        ...changes,
      });
      const after = await ctx.db.get(tx._id);
      return { before, after: await viewOf(ctx.db, after!) };
    }),
});

export const setTransactionPaid = internalMutation({
  args: {
    userId,
    transaction: v.string(),
    month: v.optional(v.string()),
    paid: v.boolean(),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const tx = await resolveTransaction(
        ctx.db,
        args.userId,
        args.transaction,
        args.month,
      );
      const target = args.paid ? "paid" : "pending";
      const changed = tx.status !== target;
      let renewal: string | undefined;
      if (changed) {
        const result = await toggleStatusForUser(ctx, args.userId, {
          id: tx._id,
        });
        if (result.renewal)
          renewal = renewalHint(result.renewal.month, result.renewal.year);
      }
      const after = await ctx.db.get(tx._id);
      return {
        changed,
        transaction: await viewOf(ctx.db, after!),
        ...(renewal ? { renewal } : {}),
      };
    }),
});

export const renewRecurring = internalMutation({
  args: { userId, transaction: v.string(), month: v.optional(v.string()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const tx = await resolveTransaction(
        ctx.db,
        args.userId,
        args.transaction,
        args.month,
      );
      const r = await renewRecurringForUser(ctx, args.userId, { id: tx._id });
      return {
        name: tx.name,
        created: r.created,
        until: formatPeriod(r.untilMonth, r.untilYear),
      };
    }),
});

export const deleteTransaction = internalMutation({
  args: {
    userId,
    transaction: v.string(),
    month: v.optional(v.string()),
    includeFuture: v.optional(v.boolean()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const tx = await resolveTransaction(
        ctx.db,
        args.userId,
        args.transaction,
        args.month,
      );
      const deleted = await viewOf(ctx.db, tx);
      const count = await deleteTransactionForUser(ctx, args.userId, {
        id: tx._id,
        mode: args.includeFuture ? "thisAndFuture" : "single",
      });
      return { deleted, deletedCount: count };
    }),
});

export const payInvoice = internalMutation({
  args: {
    userId,
    card: v.string(),
    month: v.optional(v.string()),
    amount: v.optional(v.number()),
    date: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const card = await resolveAnyCard(ctx.db, args.userId, args.card);
      const period = await invoicePeriod(ctx, args.userId, card._id, args.month);
      const r = await payInvoiceForUser(ctx, args.userId, {
        cardId: card._id,
        ...period,
        amountCents: args.amount !== undefined ? toCents(args.amount) : undefined,
        paidAt: args.date ? parseDate(args.date).ms : undefined,
      });
      const found = await getInvoiceForUser(ctx, args.userId, {
        cardId: card._id,
        ...period,
      });
      return {
        card: card.name,
        ...invoiceView(found),
        paymentId: r.paymentId,
        paidNow: toReais(r.amountCents),
        paidCount: r.count,
        renewals: r.renewals.map(
          (x) => `${x.name} (${formatPeriod(x.month, x.year)})`,
        ),
        ...(r.renewals.length
          ? {
              renewalHint:
                "Essas recorrências chegaram à última ocorrência. Pergunte ao usuário se quer renovar cada uma por mais 12 meses (renew_recurring).",
            }
          : {}),
      };
    }),
});

export const undoInvoicePayment = internalMutation({
  args: { userId, payment: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const paymentId = ctx.db.normalizeId("invoicePayments", args.payment);
      if (!paymentId) throw new ConvexError("Pagamento não encontrado.");
      const undone = await undoInvoicePaymentForUser(ctx, args.userId, {
        paymentId,
      });
      const found = await getInvoiceForUser(ctx, args.userId, undone);
      return {
        card: found.card.name,
        ...invoiceView(found),
        undoneAmount: toReais(undone.amountCents),
        reopenedCount: undone.restored,
      };
    }),
});

const vManageAction = v.union(
  v.literal("create"),
  v.literal("update"),
  v.literal("deactivate"),
);

const CATEGORY_TYPE_FROM_LABEL = {
  despesa: "expense",
  receita: "income",
  compras: "shopping",
  todas: "all",
} as const;

export const manageCategory = internalMutation({
  args: {
    userId,
    action: vManageAction,
    category: v.optional(v.string()),
    name: v.optional(v.string()),
    type: v.optional(
      v.union(
        v.literal("despesa"),
        v.literal("receita"),
        v.literal("compras"),
        v.literal("todas"),
      ),
    ),
    color: v.optional(v.string()),
    icon: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      if (args.action === "create") {
        if (!args.name || !args.type)
          throw new ConvexError("Para criar, informe name e type.");
        const id = await createCategoryForUser(ctx, args.userId, {
          name: args.name,
          type: CATEGORY_TYPE_FROM_LABEL[args.type],
          color: args.color,
          icon: args.icon,
        });
        return { id, name: args.name, action: args.action };
      }
      if (!args.category) throw new ConvexError("Informe a categoria.");
      const cat = await resolveCategory(ctx.db, args.userId, args.category);
      if (args.action === "update") {
        await updateCategoryForUser(ctx, args.userId, {
          id: cat._id,
          name: args.name,
          color: args.color,
          icon: args.icon,
        });
      } else {
        await deactivateCategoryForUser(ctx, args.userId, { id: cat._id });
      }
      return { id: cat._id, name: args.name ?? cat.name, action: args.action };
    }),
});

function checkDay(day: number | undefined, label: string) {
  if (day !== undefined && (!Number.isInteger(day) || day < 1 || day > 31))
    throw new ConvexError(`${label} precisa ser um dia entre 1 e 31.`);
  return day;
}

export const manageCard = internalMutation({
  args: {
    userId,
    action: v.union(vManageAction, v.literal("reactivate")),
    card: v.optional(v.string()),
    name: v.optional(v.string()),
    closingDay: v.optional(v.number()),
    paymentDay: v.optional(v.number()),
    limit: v.optional(v.number()),
    color: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const closingDay = checkDay(args.closingDay, "Fechamento");
      const paymentDay = checkDay(args.paymentDay, "Vencimento");
      const creditLimitCents =
        args.limit ? toCents(args.limit, "Limite") : undefined;
      if (args.action === "create") {
        if (!args.name || closingDay === undefined || paymentDay === undefined)
          throw new ConvexError(
            "Para criar, informe name, closingDay e paymentDay.",
          );
        const id = await createCardForUser(ctx, args.userId, {
          name: args.name,
          closingDay,
          paymentDay,
          color: args.color,
          creditLimitCents,
        });
        return { id, name: args.name, action: args.action };
      }
      if (!args.card) throw new ConvexError("Informe o cartão.");
      const card = await resolveAnyCard(ctx.db, args.userId, args.card);
      if (args.action === "update") {
        await updateCardForUser(ctx, args.userId, {
          id: card._id,
          name: args.name,
          closingDay,
          paymentDay,
          color: args.color,
          creditLimitCents: args.limit === 0 ? null : creditLimitCents,
        });
      } else if (args.action === "reactivate") {
        await enableCardForUser(ctx, args.userId, { id: card._id });
      } else {
        const { owedCents } = await disableCardForUser(ctx, args.userId, {
          id: card._id,
        });
        return {
          id: card._id,
          name: card.name,
          action: args.action,
          remaining: toReais(owedCents),
        };
      }
      return {
        id: card._id,
        name: args.name ?? card.name,
        action: args.action,
      };
    }),
});

const vPixKeyTypeLabel = v.union(
  v.literal("cpf"),
  v.literal("cnpj"),
  v.literal("celular"),
  v.literal("email"),
  v.literal("aleatoria"),
);

const PIX_TYPE_FROM_LABEL: Record<string, PixKeyType> = {
  cpf: "cpf",
  cnpj: "cnpj",
  celular: "phone",
  email: "email",
  aleatoria: "random",
};

function pixKeyFrom(key: string, typeLabel?: string) {
  const type = typeLabel
    ? PIX_TYPE_FROM_LABEL[typeLabel]
    : detectPixKeyType(key);
  if (!type)
    throw new ConvexError(
      `Não reconheci o tipo da chave "${key}". Informe pixKeyType (cpf, cnpj, celular, email ou aleatoria).`,
    );
  const normalized = normalizePixKey(key, type);
  if (!normalized)
    throw new ConvexError(
      `Chave "${key}" inválida para o tipo ${PIX_KEY_LABELS[type]}.`,
    );
  return { pixKey: normalized, pixKeyType: type };
}

export const manageContact = internalMutation({
  args: {
    userId,
    action: vManageAction,
    contact: v.optional(v.string()),
    name: v.optional(v.string()),
    pixKey: v.optional(v.string()),
    pixKeyType: v.optional(vPixKeyTypeLabel),
    removePixKey: v.optional(v.boolean()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const pix = args.pixKey ? pixKeyFrom(args.pixKey, args.pixKeyType) : null;
      if (args.action === "create") {
        if (!args.name) throw new ConvexError("Para criar, informe name.");
        const id = await createContactForUser(ctx, args.userId, {
          name: args.name,
          pixKey: pix?.pixKey,
          pixKeyType: pix?.pixKeyType,
        });
        return { id, name: args.name, action: args.action };
      }
      if (!args.contact) throw new ConvexError("Informe o contato.");
      const contact = await resolveContact(ctx.db, args.userId, args.contact);
      if (args.action === "update") {
        if (!args.name && !pix && !args.removePixKey)
          throw new ConvexError("Nada para alterar.");
        await updateContactForUser(ctx, args.userId, {
          id: contact._id,
          name: args.name,
          ...(pix
            ? pix
            : args.removePixKey
              ? { pixKey: null, pixKeyType: null }
              : {}),
        });
      } else {
        await disableContactForUser(ctx, args.userId, { id: contact._id });
      }
      return {
        id: contact._id,
        name: args.name ?? contact.name,
        action: args.action,
      };
    }),
});

export const createShoppingList = internalMutation({
  args: {
    userId,
    name: v.string(),
    budget: v.optional(v.number()),
    month: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const period = parsePeriod(args.month);
      const id = await createListForUser(ctx, args.userId, {
        name: args.name,
        ...period,
        budgetCents:
          args.budget !== undefined ? toCents(args.budget, "Orçamento") : 0,
      });
      const list = await ctx.db.get(id);
      return listSummary(list!);
    }),
});

export const editShoppingList = internalMutation({
  args: {
    userId,
    list: v.string(),
    name: v.optional(v.string()),
    budget: v.optional(v.number()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const list = await resolveList(ctx.db, args.userId, args.list);
      if (args.name === undefined && args.budget === undefined)
        throw new ConvexError("Nada para alterar.");
      await updateListForUser(ctx, args.userId, {
        id: list._id,
        name: args.name,
        budgetCents:
          args.budget !== undefined
            ? toCents(args.budget, "Orçamento")
            : undefined,
      });
      return listSummary((await ctx.db.get(list._id))!);
    }),
});

export const completeShoppingList = internalMutation({
  args: {
    userId,
    list: v.string(),
    date: v.optional(v.string()),
    category: v.optional(v.string()),
    card: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const list = await resolveList(ctx.db, args.userId, args.list);
      const alreadyCompleted = list.status === "completed";
      const category = args.category
        ? await resolveCategory(ctx.db, args.userId, args.category, "expense")
        : null;
      const card = args.card
        ? await resolveCard(ctx.db, args.userId, args.card)
        : null;
      const txId = await completeListForUser(ctx, args.userId, {
        id: list._id,
        completedAt: parseDate(args.date).ms,
        categoryId: category?._id,
        creditCardId: card?._id,
      });
      const expense = txId ? await ctx.db.get(txId) : null;
      return {
        list: list.name,
        alreadyCompleted,
        expenseAmount: toReais(list.totalCents),
        ...(expense
          ? {
              transactionId: expense._id,
              expense: await viewOf(ctx.db, expense),
            }
          : {}),
      };
    }),
});

export const reopenShoppingList = internalMutation({
  args: { userId, list: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const list = await resolveList(ctx.db, args.userId, args.list);
      await reopenListForUser(ctx, args.userId, { id: list._id });
      return { list: list.name, expenseRemoved: !!list.transactionId };
    }),
});

export const deleteShoppingList = internalMutation({
  args: { userId, list: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const list = await resolveList(ctx.db, args.userId, args.list);
      await removeListForUser(ctx, args.userId, { id: list._id });
      return { deleted: list.name, expenseKept: !!list.transactionId };
    }),
});

async function catalogMatch(
  db: Db,
  user: UserId,
  name: string,
  brand?: string,
): Promise<Doc<"productCatalog"> | null> {
  const wanted = normalizeText(name);
  let same = (
    await db
      .query("productCatalog")
      .withIndex("by_user", (q) => q.eq("userId", user))
      .collect()
  ).filter((p) => normalizeText(p.name) === wanted);
  if (brand) {
    const ofBrand = same.filter(
      (p) => normalizeText(p.defaultBrand ?? "") === normalizeText(brand),
    );
    same = ofBrand.length ? ofBrand : same;
  }
  if (!same.length) return null;
  return same.reduce((a, b) => (b.updatedAt > a.updatedAt ? b : a));
}

export const addShoppingItems = internalMutation({
  args: {
    userId,
    list: v.string(),
    items: v.array(
      v.object({
        name: v.string(),
        quantity: v.optional(v.number()),
        unit: v.optional(v.string()),
        price: v.optional(v.number()),
        brand: v.optional(v.string()),
        category: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const list = await resolveList(ctx.db, args.userId, args.list);
      if (list.status === "completed")
        throw new ConvexError(
          `A lista "${list.name}" já foi concluída. Reabra antes (reopen_shopping_list) ou crie outra.`,
        );
      if (!args.items.length)
        throw new ConvexError("Informe ao menos um item.");

      const ready = [];
      for (const item of args.items) {
        const product = await catalogMatch(
          ctx.db,
          args.userId,
          item.name,
          item.brand,
        );
        const quantity = item.quantity ?? 1;
        if (!(quantity > 0))
          throw new ConvexError(`Quantidade inválida para "${item.name}".`);
        const category = item.category
          ? await resolveCategory(
              ctx.db,
              args.userId,
              item.category,
              "shopping",
            )
          : null;
        ready.push({
          listId: list._id,
          catalogItemId: product?._id,
          name: item.name,
          unit: item.unit || product?.defaultUnit || "un",
          quantity,
          unitPriceCents:
            item.price !== undefined
              ? toCents(item.price, "Preço")
              : (product?.lastPriceCents ?? 0),
          brand: item.brand || product?.defaultBrand,
          categoryId: category?._id ?? product?.categoryId,
        });
      }
      for (const item of ready) await addItemForUser(ctx, args.userId, item);

      return {
        list: list.name,
        added: ready.map((i) => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
          unitPrice: toReais(i.unitPriceCents),
          ...(i.brand ? { brand: i.brand } : {}),
        })),
        withoutPrice: ready
          .filter((i) => i.unitPriceCents === 0)
          .map((i) => i.name),
      };
    }),
});

export const setItemsPurchased = internalMutation({
  args: {
    userId,
    list: v.string(),
    items: v.array(v.string()),
    purchased: v.boolean(),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const list = await resolveList(ctx.db, args.userId, args.list);
      const targets = [];
      for (const ref of args.items)
        targets.push(await resolveItem(ctx.db, args.userId, list, ref));
      for (const item of targets) {
        const current = await ctx.db.get(item._id);
        if (current && current.isPurchased !== args.purchased)
          await togglePurchasedForUser(ctx, args.userId, { itemId: item._id });
      }
      const after = (await ctx.db.get(list._id))!;
      const remaining = (await listItems(ctx.db, list._id))
        .filter((i) => !i.isPurchased)
        .map((i) => i.name);
      return {
        items: targets.map((i) => i.name),
        purchased: args.purchased,
        list: after.name,
        listStatus:
          after.status === "completed"
            ? ("concluída" as const)
            : ("ativa" as const),
        total: toReais(after.totalCents),
        remaining,
        ...(after.status === "completed" && list.status !== "completed"
          ? {
              note: `A lista foi concluída e a despesa de R$ ${toReais(after.totalCents).toFixed(2)} foi lançada automaticamente. Não lance essa compra de novo.`,
            }
          : {}),
        ...(after.status !== "completed" && list.status === "completed"
          ? {
              note: "A lista foi reaberta e a despesa que ela tinha lançado foi apagada.",
            }
          : {}),
      };
    }),
});

export const editShoppingItem = internalMutation({
  args: {
    userId,
    list: v.string(),
    item: v.string(),
    quantity: v.optional(v.number()),
    price: v.optional(v.number()),
    brand: v.optional(v.string()),
    category: v.optional(v.string()),
  },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const list = await resolveList(ctx.db, args.userId, args.list);
      const item = await resolveItem(ctx.db, args.userId, list, args.item);
      const category = args.category
        ? await resolveCategory(ctx.db, args.userId, args.category, "shopping")
        : undefined;
      if (
        args.quantity === undefined &&
        args.price === undefined &&
        args.brand === undefined &&
        !category
      )
        throw new ConvexError("Nada para alterar.");
      await updateItemForUser(ctx, args.userId, {
        id: item._id,
        quantity: args.quantity,
        unitPriceCents:
          args.price !== undefined ? toCents(args.price, "Preço") : undefined,
        brand: args.brand,
        categoryId: category?._id,
      });
      const after = (await ctx.db.get(item._id))!;
      return {
        list: list.name,
        item: after.name,
        quantity: after.quantity,
        unitPrice: toReais(after.unitPriceCents),
        total: toReais(after.totalCents),
        ...(list.transactionId && (await ctx.db.get(list.transactionId))
          ? {
              note: "A lista já está concluída: a despesa lançada por ela foi atualizada.",
            }
          : {}),
      };
    }),
});

export const deleteShoppingItem = internalMutation({
  args: { userId, list: v.string(), item: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const list = await resolveList(ctx.db, args.userId, args.list);
      const item = await resolveItem(ctx.db, args.userId, list, args.item);
      await deleteItemForUser(ctx, args.userId, { id: item._id });
      return { list: list.name, deleted: item.name };
    }),
});

export const deleteCatalogItem = internalMutation({
  args: { userId, product: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const products = await ctx.db
        .query("productCatalog")
        .withIndex("by_user", (q) => q.eq("userId", args.userId))
        .collect();
      const product = pickOne(
        products,
        args.product,
        "Produto do catálogo",
        (p) => (p.defaultBrand ? `${p.name} ${p.defaultBrand}` : p.name),
      );
      await removeCatalogItemForUser(ctx, args.userId, { id: product._id });
      return {
        deleted: product.name,
        ...(product.defaultBrand ? { brand: product.defaultBrand } : {}),
      };
    }),
});
