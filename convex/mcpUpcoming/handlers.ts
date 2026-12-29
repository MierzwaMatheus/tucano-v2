import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import {
  getDueNoticeForUser,
  setDueNoticeForUser,
  type DueNoticeSettings,
} from "../dueNotices";
import {
  asToolError,
  formatDate,
  formatPeriod,
  toReais,
} from "../lib/mcpHelpers";
import {
  DEFAULT_UPCOMING_DAYS,
  listUpcomingForUser,
  type UpcomingPayable,
} from "../upcoming";

const userId = v.id("users");

function payableForAgent(item: UpcomingPayable) {
  const due = {
    name: item.name,
    amount: toReais(item.amountCents),
    dueDate: formatDate(item.dueDate),
    daysUntilDue: item.daysUntilDue,
    overdue: item.daysUntilDue < 0,
  };
  return item.kind === "entry"
    ? { kind: "conta", id: item.id, ...due }
    : {
        kind: "fatura",
        cardId: item.cardId,
        month: formatPeriod(item.month, item.year),
        open: item.isOpen,
        ...due,
      };
}

function totalReais(items: { amountCents: number }[]): number {
  return toReais(items.reduce((sum, item) => sum + item.amountCents, 0));
}

function noticeForAgent({ enabled, hasTelegram }: DueNoticeSettings) {
  return { enabled, telegramLinked: hasTelegram };
}

export const mcpListUpcoming = internalQuery({
  args: { userId, days: v.optional(v.number()) },
  handler: async (ctx, args) =>
    asToolError(async () => {
      const days = args.days ?? DEFAULT_UPCOMING_DAYS;
      const { payables, receivables } = await listUpcomingForUser(
        ctx,
        args.userId,
        { days },
      );
      return {
        days,
        totalToPay: totalReais(payables),
        toPay: payables.map(payableForAgent),
        totalToReceive: totalReais(receivables),
        toReceive: receivables.map((item) => ({
          ...payableForAgent(item),
          kind: "receita",
        })),
      };
    }),
});

export const mcpGetDueNotice = internalQuery({
  args: { userId },
  handler: async (ctx, args) =>
    asToolError(async () =>
      noticeForAgent(await getDueNoticeForUser(ctx, args.userId)),
    ),
});

export const mcpSetDueNotice = internalMutation({
  args: { userId, enabled: v.boolean() },
  handler: async (ctx, args) =>
    asToolError(async () =>
      noticeForAgent(await setDueNoticeForUser(ctx, args.userId, args.enabled)),
    ),
});
