import { ConvexError, ObjectType, v } from "convex/values";
import {
  DatabaseReader,
  internalMutation,
  mutation,
  MutationCtx,
  query,
  QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { getOwned, requireUserId } from "./lib/ownership";
import { formatPeriod, partsInSaoPaulo, type Period } from "./lib/mcpHelpers";
import { addMonths, periodIndex } from "./lib/period";
import { noticeNewExpense } from "./categoryLimits";
import {
  competenceOf,
  encodeField,
  endOf,
  invoiceOffset,
  isPausedAt,
  lastPlannedMonth,
  laterOf,
  MONTHS_AHEAD,
  planOccurrence,
  settingsAt,
  SKIPPED_MONTH,
  startOf,
  type CardDays,
  type RuleField,
  type RuleSettings,
  type Timeline,
} from "./lib/recurrence";

type Rule = Doc<"recurringRules">;
type RuleId = Id<"recurringRules">;
type UserId = Id<"users">;
type TransactionStatus = Doc<"transactions">["status"];

const RULE_NOT_FOUND = "Recorrência não encontrada";
const MAX_RULES = 500;
const MAX_OCCURRENCES = 1000;
const MAX_CHANGES = 1000;
const DETAIL_OCCURRENCES = 60;
const MAX_MONTHS_BACK = 24;
const CRON_BATCH = 25;

const FIELDS: RuleField[] = [
  "name",
  "description",
  "amountCents",
  "categoryId",
  "contactId",
  "creditCardId",
  "isSubscription",
  "includeInStats",
  "dueDay",
];

function currentPeriod(): Period {
  const { month, year } = partsInSaoPaulo(Date.now());
  return { month, year };
}

function isBefore(a: Period, b: Period): boolean {
  return periodIndex(a) < periodIndex(b);
}

function assertPeriod({ month, year }: Period): void {
  if (
    !Number.isInteger(month) ||
    !Number.isInteger(year) ||
    month < 1 ||
    month > 12 ||
    year < 2000 ||
    year > 2100
  )
    throw new ConvexError("Mês inválido.");
}

function assertAmount(amountCents: number): void {
  if (!Number.isInteger(amountCents) || amountCents <= 0)
    throw new ConvexError("O valor precisa ser maior que zero.");
}

function assertDueDay(dueDay: number): void {
  if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31)
    throw new ConvexError("O dia da cobrança precisa ficar entre 1 e 31.");
}

function cleanName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new ConvexError("Informe o nome.");
  return trimmed;
}

async function ownedRule(
  db: DatabaseReader,
  userId: UserId,
  ruleId: RuleId,
): Promise<Rule> {
  const rule = await db.get(ruleId);
  if (!rule || rule.userId !== userId) throw new ConvexError(RULE_NOT_FOUND);
  return rule;
}

async function assertOwnedLinks(
  db: DatabaseReader,
  userId: UserId,
  links: {
    categoryId?: Id<"categories"> | null;
    contactId?: Id<"contacts"> | null;
    creditCardId?: Id<"creditCards"> | null;
  },
): Promise<void> {
  if (links.categoryId)
    await getOwned(db, links.categoryId, userId, "Categoria não encontrada");
  if (links.contactId)
    await getOwned(db, links.contactId, userId, "Contato não encontrado");
  if (links.creditCardId)
    await getOwned(db, links.creditCardId, userId, "Cartão não encontrado");
}

async function ruleChanges(db: DatabaseReader, ruleId: RuleId) {
  return await db
    .query("recurringRuleChanges")
    .withIndex("by_rule", (q) => q.eq("ruleId", ruleId))
    .take(MAX_CHANGES);
}

async function loadTimeline(
  db: DatabaseReader,
  rule: Rule,
): Promise<Timeline> {
  const changes = await ruleChanges(db, rule._id);
  const refs = new Set<string>();
  if (rule.creditCardId) refs.add(rule.creditCardId);
  for (const change of changes) {
    if (change.field !== "creditCardId") continue;
    if (change.before) refs.add(change.before);
    if (change.after) refs.add(change.after);
  }
  const cards = new Map<string, CardDays>();
  for (const ref of refs) {
    const id = db.normalizeId("creditCards", ref);
    const card = id ? await db.get(id) : null;
    if (card) cards.set(ref, card);
  }
  return { rule, changes, cards };
}

async function occurrencesFrom(
  db: DatabaseReader,
  ruleId: RuleId,
  from: Period,
): Promise<Doc<"transactions">[]> {
  const rows = await db
    .query("transactions")
    .withIndex("by_recurring_rule_period", (q) =>
      q.eq("recurringRuleId", ruleId).gte("competenceYear", from.year),
    )
    .take(MAX_OCCURRENCES);
  return rows.filter((tx) => !isBefore(competenceOf(tx), from));
}

async function lastOccurrence(db: DatabaseReader, ruleId: RuleId) {
  return await db
    .query("transactions")
    .withIndex("by_recurring_rule_period", (q) =>
      q.eq("recurringRuleId", ruleId),
    )
    .order("desc")
    .first();
}

async function generateFrom(
  ctx: MutationCtx,
  rule: Rule,
  from: Period,
  firstStatus: TransactionStatus = "pending",
): Promise<number> {
  const start = laterOf(from, startOf(rule));
  const until = periodIndex(lastPlannedMonth(rule, currentPeriod()));
  if (periodIndex(start) > until) return 0;

  const timeline = await loadTimeline(ctx.db, rule);
  const taken = new Set(
    (await occurrencesFrom(ctx.db, rule._id, start)).map((tx) =>
      periodIndex(competenceOf(tx)),
    ),
  );
  for (const change of timeline.changes) {
    if (change.field === SKIPPED_MONTH)
      taken.add(periodIndex({ month: change.fromMonth, year: change.fromYear }));
  }

  let created = 0;
  for (
    let period = start;
    periodIndex(period) <= until;
    period = addMonths(period, 1)
  ) {
    if (taken.has(periodIndex(period))) continue;
    if (isPausedAt(timeline.changes, period)) continue;
    const plan = planOccurrence(timeline, period);
    if (!plan) continue;
    const { dueDay: _dueDay, ...settings } = plan.settings;
    await ctx.db.insert("transactions", {
      ...settings,
      userId: rule.userId,
      type: rule.type,
      date: plan.date,
      dueDate: plan.dueDate,
      status: created === 0 ? firstStatus : "pending",
      isCredit: settings.creditCardId !== undefined,
      isRecurring: true,
      recurringRuleId: rule._id,
      recurringGroupId: rule.legacyGroupId ?? rule._id,
      competenceMonth: period.month,
      competenceYear: period.year,
      createdAt: Date.now(),
    });
    created++;
  }
  return created;
}

async function completeRule(ctx: MutationCtx, rule: Rule): Promise<number> {
  if (rule.status !== "active") return 0;
  const last = await lastOccurrence(ctx.db, rule._id);
  const until = lastPlannedMonth(rule, currentPeriod());
  if (last && !isBefore(competenceOf(last), until)) return 0;

  let from = laterOf(currentPeriod(), startOf(rule));
  if (last) from = laterOf(from, addMonths(competenceOf(last), 1));
  return await generateFrom(ctx, rule, from);
}

async function recordChange(
  ctx: MutationCtx,
  rule: Rule,
  field: string,
  before: string | undefined,
  after: string | undefined,
  from: Period,
): Promise<void> {
  await ctx.db.insert("recurringRuleChanges", {
    userId: rule.userId,
    ruleId: rule._id,
    field,
    before,
    after,
    fromMonth: from.month,
    fromYear: from.year,
    createdAt: Date.now(),
  });
}

async function resolveFrom(
  db: DatabaseReader,
  rule: Rule,
  args: { fromMonth?: number; fromYear?: number },
): Promise<Period> {
  if ((args.fromMonth === undefined) !== (args.fromYear === undefined))
    throw new ConvexError("Informe o mês e o ano.");
  const current = currentPeriod();
  const asked =
    args.fromMonth !== undefined && args.fromYear !== undefined
      ? { month: args.fromMonth, year: args.fromYear }
      : current;
  assertPeriod(asked);
  const from = laterOf(asked, startOf(rule));
  const last = await lastOccurrence(db, rule._id);
  const horizon = laterOf(
    addMonths(current, MONTHS_AHEAD - 1),
    startOf(rule),
  );
  const limit = last ? laterOf(horizon, competenceOf(last)) : horizon;
  if (isBefore(limit, from))
    throw new ConvexError(
      `Escolha um mês até ${formatPeriod(limit.month, limit.year)}.`,
    );
  return from;
}

async function removePendingFrom(
  ctx: MutationCtx,
  ruleId: RuleId,
  from: Period,
): Promise<number> {
  const pending = (await occurrencesFrom(ctx.db, ruleId, from)).filter(
    (tx) => tx.status === "pending",
  );
  await Promise.all(pending.map((tx) => ctx.db.delete(tx._id)));
  return pending.length;
}

export const createRuleArgs = {
  type: v.union(v.literal("income"), v.literal("expense")),
  name: v.string(),
  description: v.optional(v.string()),
  amountCents: v.number(),
  date: v.number(),
  dueDay: v.optional(v.number()),
  categoryId: v.optional(v.id("categories")),
  contactId: v.optional(v.id("contacts")),
  creditCardId: v.optional(v.id("creditCards")),
  isSubscription: v.optional(v.boolean()),
  includeInStats: v.optional(v.boolean()),
  endMonth: v.optional(v.number()),
  endYear: v.optional(v.number()),
};

export async function createRuleForUser(
  ctx: MutationCtx,
  userId: UserId,
  args: ObjectType<typeof createRuleArgs>,
  firstStatus: TransactionStatus = "pending",
): Promise<RuleId> {
  const name = cleanName(args.name);
  assertAmount(args.amountCents);
  await assertOwnedLinks(ctx.db, userId, args);

  const { day, month, year } = partsInSaoPaulo(args.date);
  const dueDay = args.dueDay ?? day;
  assertDueDay(dueDay);
  const card = args.creditCardId ? await ctx.db.get(args.creditCardId) : null;
  const start = addMonths(
    { month, year },
    invoiceOffset(dueDay, card ?? undefined),
  );
  if (isBefore(start, addMonths(currentPeriod(), -MAX_MONTHS_BACK)))
    throw new ConvexError(
      `A primeira cobrança pode ter no máximo ${MAX_MONTHS_BACK} meses.`,
    );

  if ((args.endMonth === undefined) !== (args.endYear === undefined))
    throw new ConvexError("Informe o mês e o ano do fim.");
  if (args.endMonth !== undefined && args.endYear !== undefined) {
    const end = { month: args.endMonth, year: args.endYear };
    assertPeriod(end);
    if (isBefore(end, start))
      throw new ConvexError("O fim não pode ser antes do começo.");
  }

  const now = Date.now();
  const ruleId = await ctx.db.insert("recurringRules", {
    userId,
    type: args.type,
    name,
    description: args.description?.trim() || undefined,
    amountCents: args.amountCents,
    categoryId: args.categoryId,
    contactId: args.contactId,
    creditCardId: args.creditCardId,
    isSubscription: args.isSubscription ?? false,
    includeInStats: args.includeInStats ?? true,
    dueDay,
    startMonth: start.month,
    startYear: start.year,
    endMonth: args.endMonth,
    endYear: args.endYear,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  const rule = await ownedRule(ctx.db, userId, ruleId);
  await generateFrom(ctx, rule, start, firstStatus);
  if (rule.type === "expense" && rule.includeInStats)
    await noticeNewExpense(ctx, userId, rule.categoryId, args);
  return ruleId;
}

export const create = mutation({
  args: createRuleArgs,
  handler: async (ctx, args) =>
    await createRuleForUser(ctx, await requireUserId(ctx), args),
});

const fromArgs = {
  ruleId: v.id("recurringRules"),
  fromMonth: v.optional(v.number()),
  fromYear: v.optional(v.number()),
};
type FromArgs = ObjectType<typeof fromArgs>;

export const updateRuleArgs = {
  ...fromArgs,
  name: v.optional(v.string()),
  description: v.optional(v.union(v.string(), v.null())),
  amountCents: v.optional(v.number()),
  categoryId: v.optional(v.union(v.id("categories"), v.null())),
  contactId: v.optional(v.union(v.id("contacts"), v.null())),
  creditCardId: v.optional(v.union(v.id("creditCards"), v.null())),
  isSubscription: v.optional(v.boolean()),
  includeInStats: v.optional(v.boolean()),
  dueDay: v.optional(v.number()),
  end: v.optional(
    v.union(v.object({ month: v.number(), year: v.number() }), v.null()),
  ),
};

function keepOrClear<T>(
  asked: T | null | undefined,
  latest: T | undefined,
): T | undefined {
  return asked === undefined ? latest : (asked ?? undefined);
}

async function applySettings(
  ctx: MutationCtx,
  rule: Rule,
  args: ObjectType<typeof updateRuleArgs>,
  from: Period,
): Promise<void> {
  const desired: RuleSettings = {
    name: args.name === undefined ? rule.name : cleanName(args.name),
    description: keepOrClear(
      typeof args.description === "string"
        ? args.description.trim() || null
        : args.description,
      rule.description,
    ),
    amountCents: args.amountCents ?? rule.amountCents,
    categoryId: keepOrClear(args.categoryId, rule.categoryId),
    contactId: keepOrClear(args.contactId, rule.contactId),
    creditCardId: keepOrClear(args.creditCardId, rule.creditCardId),
    isSubscription: args.isSubscription ?? rule.isSubscription,
    includeInStats: args.includeInStats ?? rule.includeInStats,
    dueDay: args.dueDay ?? rule.dueDay,
  };
  assertAmount(desired.amountCents);
  assertDueDay(desired.dueDay);

  const occurrences = await occurrencesFrom(ctx.db, rule._id, from);
  const paid = new Set(
    occurrences
      .filter((tx) => tx.status === "paid")
      .map((tx) => periodIndex(competenceOf(tx))),
  );
  let scheduleFrom = from;
  while (paid.has(periodIndex(scheduleFrom)))
    scheduleFrom = addMonths(scheduleFrom, 1);

  const { changes } = await loadTimeline(ctx.db, rule);
  const changed: RuleField[] = [];
  for (const field of FIELDS) {
    if (args[field] === undefined) continue;
    const isSchedule = field === "creditCardId" || field === "dueDay";
    const since = isSchedule ? scheduleFrom : from;
    const before = encodeField(settingsAt(rule, changes, since)[field]);
    const after = encodeField(desired[field]);
    if (after === before && after === encodeField(rule[field])) continue;
    await recordChange(ctx, rule, field, before, after, since);
    changed.push(field);
  }
  if (changed.length === 0) return;

  await ctx.db.patch(rule._id, { ...desired, updatedAt: Date.now() });
  const updated: Rule = { ...rule, ...desired };
  const { dueDay: _dueDay, ...values } = desired;
  const patch: Partial<typeof values> = Object.fromEntries(
    Object.entries(values).filter(([field]) =>
      changed.includes(field as RuleField),
    ),
  );
  const rescheduled =
    changed.includes("creditCardId") || changed.includes("dueDay");
  const timeline = await loadTimeline(ctx.db, updated);
  for (const tx of occurrences) {
    if (tx.status !== "pending" || tx.isRuleOverride) continue;
    if (!rescheduled) {
      await ctx.db.patch(tx._id, patch);
      continue;
    }
    if (isBefore(competenceOf(tx), scheduleFrom)) continue;
    const plan = planOccurrence(timeline, competenceOf(tx));
    if (!plan) {
      await ctx.db.delete(tx._id);
      continue;
    }
    await ctx.db.patch(tx._id, {
      ...patch,
      isCredit: plan.settings.creditCardId !== undefined,
      date: plan.date,
      dueDate: plan.dueDate,
    });
  }
  if (rescheduled && updated.status === "active")
    await generateFrom(ctx, updated, scheduleFrom);
}

async function applyEnd(
  ctx: MutationCtx,
  rule: Rule,
  end: Period | null,
  from: Period,
): Promise<void> {
  if (end) {
    assertPeriod(end);
    if (isBefore(end, startOf(rule)))
      throw new ConvexError("O fim não pode ser antes do começo.");
  }
  const previous = endOf(rule);
  const before = previous
    ? formatPeriod(previous.month, previous.year)
    : undefined;
  const after = end ? formatPeriod(end.month, end.year) : undefined;
  if (before === after) return;
  await recordChange(ctx, rule, "end", before, after, from);
  await ctx.db.patch(rule._id, {
    endMonth: end?.month,
    endYear: end?.year,
    updatedAt: Date.now(),
  });
  if (end) await removePendingFrom(ctx, rule._id, addMonths(end, 1));
}

export async function updateRuleForUser(
  ctx: MutationCtx,
  userId: UserId,
  args: ObjectType<typeof updateRuleArgs>,
): Promise<void> {
  const rule = await ownedRule(ctx.db, userId, args.ruleId);
  if (rule.status === "cancelled")
    throw new ConvexError("Uma recorrência cancelada não pode ser alterada.");
  await assertOwnedLinks(ctx.db, userId, args);
  const from = await resolveFrom(ctx.db, rule, args);
  if (args.end !== undefined) await applyEnd(ctx, rule, args.end, from);
  await applySettings(
    ctx,
    await ownedRule(ctx.db, userId, rule._id),
    args,
    from,
  );
  await completeRule(ctx, await ownedRule(ctx.db, userId, rule._id));
}

export const update = mutation({
  args: updateRuleArgs,
  handler: async (ctx, args) =>
    await updateRuleForUser(ctx, await requireUserId(ctx), args),
});

export async function pauseRuleForUser(
  ctx: MutationCtx,
  userId: UserId,
  args: FromArgs,
): Promise<{ removed: number }> {
  const rule = await ownedRule(ctx.db, userId, args.ruleId);
  if (rule.status !== "active")
    throw new ConvexError("Só dá para pausar uma recorrência ativa.");
  const from = await resolveFrom(ctx.db, rule, args);
  await recordChange(ctx, rule, "status", "active", "paused", from);
  await ctx.db.patch(rule._id, { status: "paused", updatedAt: Date.now() });
  return { removed: await removePendingFrom(ctx, rule._id, from) };
}

export const pause = mutation({
  args: fromArgs,
  handler: async (ctx, args) =>
    await pauseRuleForUser(ctx, await requireUserId(ctx), args),
});

export async function resumeRuleForUser(
  ctx: MutationCtx,
  userId: UserId,
  args: FromArgs,
): Promise<{ created: number }> {
  const rule = await ownedRule(ctx.db, userId, args.ruleId);
  if (rule.status !== "paused")
    throw new ConvexError("Só dá para retomar uma recorrência pausada.");
  const from = await resolveFrom(ctx.db, rule, args);
  const end = endOf(rule);
  if (end && isBefore(end, from))
    throw new ConvexError(
      `Esta recorrência termina em ${formatPeriod(end.month, end.year)}. Mude o fim antes de retomar.`,
    );
  await recordChange(ctx, rule, "status", "paused", "active", from);
  await ctx.db.patch(rule._id, { status: "active", updatedAt: Date.now() });
  return {
    created: await generateFrom(ctx, { ...rule, status: "active" }, from),
  };
}

export const resume = mutation({
  args: fromArgs,
  handler: async (ctx, args) =>
    await resumeRuleForUser(ctx, await requireUserId(ctx), args),
});

async function cancelFrom(
  ctx: MutationCtx,
  rule: Rule,
  from: Period,
): Promise<number> {
  const previous = endOf(rule);
  const last = addMonths(from, -1);
  const end = previous && isBefore(previous, last) ? previous : last;
  if (rule.status !== "cancelled")
    await recordChange(ctx, rule, "status", rule.status, "cancelled", from);
  await ctx.db.patch(rule._id, {
    status: "cancelled",
    endMonth: end.month,
    endYear: end.year,
    updatedAt: Date.now(),
  });
  return await removePendingFrom(ctx, rule._id, from);
}

export async function cancelRuleForUser(
  ctx: MutationCtx,
  userId: UserId,
  args: FromArgs,
): Promise<{ removed: number }> {
  const rule = await ownedRule(ctx.db, userId, args.ruleId);
  if (rule.status === "cancelled")
    throw new ConvexError("Esta recorrência já está cancelada.");
  const from = await resolveFrom(ctx.db, rule, args);
  return { removed: await cancelFrom(ctx, rule, from) };
}

export const cancel = mutation({
  args: fromArgs,
  handler: async (ctx, args) =>
    await cancelRuleForUser(ctx, await requireUserId(ctx), args),
});

export async function deleteOccurrenceForUser(
  ctx: MutationCtx,
  userId: UserId,
  tx: Doc<"transactions">,
  ruleId: RuleId,
  mode: "single" | "thisAndFuture",
): Promise<number> {
  const rule = await ownedRule(ctx.db, userId, ruleId);
  await ctx.db.delete(tx._id);
  if (mode === "thisAndFuture")
    return 1 + (await cancelFrom(ctx, rule, competenceOf(tx)));
  await recordChange(
    ctx,
    rule,
    SKIPPED_MONTH,
    encodeField(tx.amountCents),
    undefined,
    competenceOf(tx),
  );
  return 1;
}

export const generateUpcoming = internalMutation({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args): Promise<{ created: number }> => {
    const page = await ctx.db
      .query("recurringRules")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .paginate({ numItems: CRON_BATCH, cursor: args.cursor ?? null });
    let created = 0;
    for (const rule of page.page) created += await completeRule(ctx, rule);
    if (!page.isDone)
      await ctx.scheduler.runAfter(0, internal.recurring.generateUpcoming, {
        cursor: page.continueCursor,
      });
    return { created };
  },
});

export type RuleSituation = "active" | "paused" | "cancelled" | "ended";

function situationOf(rule: Rule, current: Period): RuleSituation {
  const end = endOf(rule);
  if (rule.status === "active" && end && isBefore(end, current)) return "ended";
  return rule.status;
}

function upcomingAmount(timeline: Timeline, reference: Period) {
  const now = settingsAt(timeline.rule, timeline.changes, reference);
  const months = timeline.changes
    .filter((c) => c.field === "amountCents")
    .map((c) => ({ month: c.fromMonth, year: c.fromYear }))
    .filter((period) => isBefore(reference, period))
    .sort((a, b) => periodIndex(a) - periodIndex(b));
  for (const period of months) {
    const { amountCents } = settingsAt(
      timeline.rule,
      timeline.changes,
      period,
    );
    if (amountCents !== now.amountCents) return { ...period, amountCents };
  }
  return null;
}

async function ruleView(db: DatabaseReader, rule: Rule) {
  const current = currentPeriod();
  const reference = laterOf(current, startOf(rule));
  const timeline = await loadTimeline(db, rule);
  const settings = settingsAt(rule, timeline.changes, reference);
  const [card, category, contact, upcoming] = await Promise.all([
    settings.creditCardId ? db.get(settings.creditCardId) : null,
    settings.categoryId ? db.get(settings.categoryId) : null,
    settings.contactId ? db.get(settings.contactId) : null,
    occurrencesFrom(db, rule._id, current),
  ]);
  const next = upcoming.find((tx) => tx.status === "pending");
  return {
    _id: rule._id,
    type: rule.type,
    ...settings,
    status: rule.status,
    situation: situationOf(rule, current),
    start: startOf(rule),
    end: endOf(rule),
    card: card ? { _id: card._id, name: card.name } : null,
    category: category
      ? { _id: category._id, name: category.name, icon: category.icon }
      : null,
    contact: contact ? { _id: contact._id, name: contact.name } : null,
    upcomingAmount: upcomingAmount(timeline, reference),
    next: next
      ? {
          ...competenceOf(next),
          amountCents: next.amountCents,
          dueDate:
            next.dueDate ??
            planOccurrence(timeline, competenceOf(next))?.dueDate ??
            next.date,
        }
      : null,
  };
}

export type RuleView = Awaited<ReturnType<typeof ruleView>>;

function totalOf(rules: RuleView[]) {
  const monthlyCents = rules.reduce((sum, r) => sum + r.amountCents, 0);
  return {
    count: rules.length,
    monthlyCents,
    yearlyCents: monthlyCents * 12,
  };
}

export async function listRulesForUser(ctx: QueryCtx, userId: UserId) {
  const docs = await ctx.db
    .query("recurringRules")
    .withIndex("by_user_status", (q) => q.eq("userId", userId))
    .take(MAX_RULES);
  const rules = await Promise.all(docs.map((rule) => ruleView(ctx.db, rule)));
  rules.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
  const counted = rules.filter(
    (r) => r.situation === "active" && r.includeInStats,
  );
  const expenses = counted.filter((r) => r.type === "expense");
  return {
    rules,
    totals: {
      subscriptions: totalOf(expenses.filter((r) => r.isSubscription)),
      fixedBills: totalOf(expenses.filter((r) => !r.isSubscription)),
      expenses: totalOf(expenses),
      income: totalOf(counted.filter((r) => r.type === "income")),
    },
  };
}

export const list = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return await listRulesForUser(ctx, userId);
  },
});

async function displayValue(
  db: DatabaseReader,
  field: string,
  value: string | undefined,
): Promise<string | null> {
  if (value === undefined) return null;
  if (
    field !== "categoryId" &&
    field !== "contactId" &&
    field !== "creditCardId"
  )
    return value;
  const table = {
    categoryId: "categories",
    contactId: "contacts",
    creditCardId: "creditCards",
  } as const;
  const id = db.normalizeId(table[field], value);
  const doc = id ? await db.get(id) : null;
  return doc?.name ?? null;
}

export async function getRuleForUser(
  ctx: QueryCtx,
  userId: UserId,
  args: { ruleId: RuleId },
) {
  const rule = await ownedRule(ctx.db, userId, args.ruleId);
  const changes = await ruleChanges(ctx.db, rule._id);
  const occurrences = await ctx.db
    .query("transactions")
    .withIndex("by_recurring_rule_period", (q) =>
      q.eq("recurringRuleId", rule._id),
    )
    .order("desc")
    .take(DETAIL_OCCURRENCES);
  return {
    rule: await ruleView(ctx.db, rule),
    changes: await Promise.all(
      changes.reverse().map(async (change) => ({
        _id: change._id,
        field: change.field,
        before: await displayValue(ctx.db, change.field, change.before),
        after: await displayValue(ctx.db, change.field, change.after),
        from: { month: change.fromMonth, year: change.fromYear },
        createdAt: change.createdAt,
      })),
    ),
    occurrences: occurrences.map((tx) => ({
      _id: tx._id,
      ...competenceOf(tx),
      amountCents: tx.amountCents,
      status: tx.status,
      date: tx.date,
      dueDate: tx.dueDate ?? null,
      isOverride: tx.isRuleOverride ?? false,
    })),
  };
}

export const get = query({
  args: { ruleId: v.id("recurringRules") },
  handler: async (ctx, args) => {
    const userId = await getAuthUserId(ctx);
    if (!userId) return null;
    return await getRuleForUser(ctx, userId, args);
  },
});
