import { ConvexError, v } from "convex/values";
import {
  internalMutation,
  internalQuery,
  type DatabaseReader,
  type MutationCtx,
  type QueryCtx,
} from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import {
  cancelRuleForUser,
  createRuleForUser,
  getRuleForUser,
  listRulesForUser,
  pauseRuleForUser,
  resumeRuleForUser,
  updateRuleForUser,
  type RuleView,
} from "../recurring";
import {
  asToolError,
  formatDate,
  formatPeriod,
  meansNone,
  parseDate,
  parsePeriod,
  pickOne,
  toCents,
  toReais,
  type Period,
} from "../lib/mcpHelpers";
import { SKIPPED_MONTH } from "../lib/recurrence";
import { resolveCard, resolveCategory, resolveContact } from "../mcpTools";

const userId = v.id("users");
const MAX_RULES = 500;

const SITUATION_LABEL = {
  active: "ativa",
  paused: "pausada",
  cancelled: "cancelada",
  ended: "encerrada",
} as const;

const FIELD_LABEL: Record<string, string> = {
  name: "nome",
  description: "descrição",
  amountCents: "valor",
  categoryId: "categoria",
  contactId: "contato",
  creditCardId: "cartão",
  isSubscription: "assinatura",
  includeInStats: "no resumo",
  dueDay: "dia da cobrança",
  end: "último mês",
  status: "situação",
  [SKIPPED_MONTH]: "mês apagado",
};

function month(period: Period): string {
  return formatPeriod(period.month, period.year);
}

async function resolveRule(
  db: DatabaseReader,
  user: Id<"users">,
  ref: string,
): Promise<Doc<"recurringRules">> {
  const all = await db
    .query("recurringRules")
    .withIndex("by_user_status", (q) => q.eq("userId", user))
    .take(MAX_RULES);
  if (all.some((rule) => rule._id === ref))
    return pickOne(all, ref, "Recorrência", (rule) => rule.name);
  const open = all.filter((rule) => rule.status !== "cancelled");
  return pickOne(open, ref, "Recorrência", (rule) => rule.name);
}

function ruleForAgent(rule: RuleView) {
  return {
    id: rule._id,
    name: rule.name,
    type: rule.type === "expense" ? "despesa" : "receita",
    amount: toReais(rule.amountCents),
    situation: SITUATION_LABEL[rule.situation],
    subscription: rule.isSubscription,
    inStats: rule.includeInStats,
    dueDay: rule.dueDay,
    start: month(rule.start),
    ...(rule.end ? { end: month(rule.end) } : {}),
    ...(rule.card ? { card: rule.card.name } : {}),
    ...(rule.category ? { category: rule.category.name } : {}),
    ...(rule.contact ? { contact: rule.contact.name } : {}),
    ...(rule.description ? { description: rule.description } : {}),
    ...(rule.next
      ? {
          next: {
            month: month(rule.next),
            due: formatDate(rule.next.dueDate),
            amount: toReais(rule.next.amountCents),
          },
        }
      : {}),
    ...(rule.upcomingAmount
      ? {
          newAmount: {
            from: month(rule.upcomingAmount),
            amount: toReais(rule.upcomingAmount.amountCents),
          },
        }
      : {}),
  };
}

function changeValue(
  field: string,
  value: string | null,
): string | number | null {
  if (value === null) return null;
  if (field === "amountCents" || field === SKIPPED_MONTH)
    return toReais(Number(value));
  if (field === "status" && value in SITUATION_LABEL)
    return SITUATION_LABEL[value as keyof typeof SITUATION_LABEL];
  if (field === "isSubscription" || field === "includeInStats")
    return value === "true" ? "sim" : "não";
  return value;
}

async function detailForAgent(
  ctx: QueryCtx,
  user: Id<"users">,
  ruleId: Id<"recurringRules">,
) {
  const detail = await getRuleForUser(ctx, user, { ruleId });
  return {
    recurring: ruleForAgent(detail.rule),
    history: detail.changes.map((change) => ({
      change: FIELD_LABEL[change.field] ?? change.field,
      before: changeValue(change.field, change.before),
      after: changeValue(change.field, change.after),
      from: month(change.from),
      changedOn: formatDate(change.createdAt),
    })),
    occurrences: detail.occurrences.map((tx) => ({
      id: tx._id,
      month: month(tx),
      amount: toReais(tx.amountCents),
      status: tx.status === "paid" ? "pago" : "pendente",
      due: formatDate(tx.dueDate ?? tx.date),
      onlyThisMonth: tx.isOverride,
    })),
  };
}

async function viewForAgent(
  ctx: MutationCtx,
  user: Id<"users">,
  ruleId: Id<"recurringRules">,
) {
  return ruleForAgent((await getRuleForUser(ctx, user, { ruleId })).rule);
}

function fromPeriod(text: string | undefined) {
  if (!text) return {};
  const period = parsePeriod(text);
  return { fromMonth: period.month, fromYear: period.year };
}

export const mcpListRecurring = internalQuery({
  args: { userId, includeCancelled: v.optional(v.boolean()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const { rules, totals } = await listRulesForUser(ctx, args.userId);
      const total = (t: typeof totals.expenses) => ({
        count: t.count,
        perMonth: toReais(t.monthlyCents),
        perYear: toReais(t.yearlyCents),
      });
      return {
        totals: {
          subscriptions: total(totals.subscriptions),
          fixedBills: total(totals.fixedBills),
          expenses: total(totals.expenses),
          income: total(totals.income),
        },
        recurring: rules
          .filter(
            (rule) =>
              args.includeCancelled ||
              rule.situation === "active" ||
              rule.situation === "paused",
          )
          .map(ruleForAgent),
      };
    }),
});

export const mcpGetRecurring = internalQuery({
  args: { userId, recurring: v.string() },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const rule = await resolveRule(ctx.db, args.userId, args.recurring);
      return await detailForAgent(ctx, args.userId, rule._id);
    }),
});

export const mcpCreateRecurring = internalMutation({
  args: {
    userId,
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
  handler: async (ctx, args) =>
    asToolError(async () => {
      const type = args.type === "despesa" ? "expense" : "income";
      const card = args.card
        ? await resolveCard(ctx.db, args.userId, args.card)
        : null;
      const category = args.category
        ? await resolveCategory(ctx.db, args.userId, args.category, type)
        : null;
      const contact = args.contact
        ? await resolveContact(ctx.db, args.userId, args.contact)
        : null;
      const end = args.end ? parsePeriod(args.end) : undefined;
      const ruleId = await createRuleForUser(
        ctx,
        args.userId,
        {
          type,
          name: args.name,
          amountCents: toCents(args.amount),
          date: parseDate(args.date).ms,
          creditCardId: card?._id,
          categoryId: category?._id,
          contactId: contact?._id,
          description: args.description,
          isSubscription: args.subscription,
          includeInStats: args.inStats,
          endMonth: end?.month,
          endYear: end?.year,
        },
        args.paid ? "paid" : "pending",
      );
      return { recurring: await viewForAgent(ctx, args.userId, ruleId) };
    }),
});

export const mcpUpdateRecurring = internalMutation({
  args: {
    userId,
    recurring: v.string(),
    from: v.optional(v.string()),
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
  handler: async (ctx, args) =>
    asToolError(async () => {
      const rule = await resolveRule(ctx.db, args.userId, args.recurring);
      const optional = async <T>(
        ref: string | undefined,
        find: (ref: string) => Promise<T>,
      ): Promise<T | null | undefined> => {
        if (ref === undefined) return undefined;
        return meansNone(ref) ? null : await find(ref);
      };
      const changes = {
        name: args.name,
        amountCents:
          args.amount === undefined ? undefined : toCents(args.amount),
        dueDay: args.dueDay,
        creditCardId: await optional(
          args.card,
          async (ref) => (await resolveCard(ctx.db, args.userId, ref))._id,
        ),
        categoryId: await optional(
          args.category,
          async (ref) =>
            (await resolveCategory(ctx.db, args.userId, ref, rule.type))._id,
        ),
        contactId: await optional(
          args.contact,
          async (ref) => (await resolveContact(ctx.db, args.userId, ref))._id,
        ),
        description: args.description,
        isSubscription: args.subscription,
        includeInStats: args.inStats,
        end: await optional(args.end, async (ref) => parsePeriod(ref)),
      };
      if (Object.values(changes).every((value) => value === undefined))
        throw new ConvexError("Nada para alterar.");
      const before = await viewForAgent(ctx, args.userId, rule._id);
      await updateRuleForUser(ctx, args.userId, {
        ruleId: rule._id,
        ...fromPeriod(args.from),
        ...changes,
      });
      return {
        before,
        after: await viewForAgent(ctx, args.userId, rule._id),
      };
    }),
});

const actionArgs = {
  userId,
  recurring: v.string(),
  from: v.optional(v.string()),
};

export const mcpPauseRecurring = internalMutation({
  args: actionArgs,
  handler: async (ctx, args) =>
    asToolError(async () => {
      const rule = await resolveRule(ctx.db, args.userId, args.recurring);
      const { removed } = await pauseRuleForUser(ctx, args.userId, {
        ruleId: rule._id,
        ...fromPeriod(args.from),
      });
      return {
        recurring: await viewForAgent(ctx, args.userId, rule._id),
        removedPending: removed,
      };
    }),
});

export const mcpResumeRecurring = internalMutation({
  args: actionArgs,
  handler: async (ctx, args) =>
    asToolError(async () => {
      const rule = await resolveRule(ctx.db, args.userId, args.recurring);
      const { created } = await resumeRuleForUser(ctx, args.userId, {
        ruleId: rule._id,
        ...fromPeriod(args.from),
      });
      return {
        recurring: await viewForAgent(ctx, args.userId, rule._id),
        createdMonths: created,
      };
    }),
});

export const mcpCancelRecurring = internalMutation({
  args: actionArgs,
  handler: async (ctx, args) =>
    asToolError(async () => {
      const rule = await resolveRule(ctx.db, args.userId, args.recurring);
      const { removed } = await cancelRuleForUser(ctx, args.userId, {
        ruleId: rule._id,
        ...fromPeriod(args.from),
      });
      return {
        recurring: await viewForAgent(ctx, args.userId, rule._id),
        removedPending: removed,
      };
    }),
});
