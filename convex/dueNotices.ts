import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import {
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { getAuthUserId } from "./lib/currentUser";
import { formatPeriod, todayIso } from "./lib/mcpHelpers";
import { requireUserId } from "./lib/ownership";
import {
  escapeHtml,
  formatCents,
  sendTelegramMessage,
} from "./patrimonio/telegram";
import { listUpcomingForUser, type UpcomingPayable } from "./upcoming";

const OVERDUE_NOTICE_DAYS = [1, 3, 7];
const TARGETS_PER_PAGE = 100;
const MAX_ITEMS_PER_SECTION = 10;
const MAX_NAME_LENGTH = 60;

export interface DueNoticeSettings {
  enabled: boolean;
  hasTelegram: boolean;
}

export async function getDueNoticeForUser(
  ctx: QueryCtx | MutationCtx,
  userId: Id<"users">,
): Promise<DueNoticeSettings> {
  const user = await ctx.db.get(userId);
  if (!user) throw new ConvexError("Usuário não encontrado.");
  return {
    enabled: user.dueNoticeEnabled ?? true,
    hasTelegram: !!user.telegramId,
  };
}

export async function setDueNoticeForUser(
  ctx: MutationCtx,
  userId: Id<"users">,
  enabled: boolean,
): Promise<DueNoticeSettings> {
  await ctx.db.patch(userId, { dueNoticeEnabled: enabled });
  return await getDueNoticeForUser(ctx, userId);
}

export const getSettings = query({
  args: {},
  handler: async (ctx) => {
    const userId = await getAuthUserId(ctx);
    return userId ? await getDueNoticeForUser(ctx, userId) : null;
  },
});

export const setEnabled = mutation({
  args: { enabled: v.boolean() },
  handler: async (ctx, args) =>
    await setDueNoticeForUser(ctx, await requireUserId(ctx), args.enabled),
});

function itemLine(item: UpcomingPayable): string {
  const name =
    item.name.length > MAX_NAME_LENGTH
      ? `${item.name.slice(0, MAX_NAME_LENGTH - 1)}…`
      : item.name;
  const label =
    item.kind === "invoice"
      ? `Fatura ${name} ${formatPeriod(item.month, item.year).split("-").reverse().join("/")}`
      : name;
  const late = -item.daysUntilDue;
  return [
    `• <b>${escapeHtml(label)}</b>`,
    formatCents(item.amountCents),
    ...(item.kind === "invoice" && item.isOpen ? ["valor até agora"] : []),
    ...(late > 0 ? [late === 1 ? "há 1 dia" : `há ${late} dias`] : []),
  ].join(" · ");
}

export function buildDueNoticeMessage(
  payables: UpcomingPayable[],
  appUrl?: string,
): string | null {
  const sections = [
    {
      title: "Vence hoje",
      items: payables.filter((item) => item.daysUntilDue === 0),
    },
    {
      title: "Vence amanhã",
      items: payables.filter((item) => item.daysUntilDue === 1),
    },
    {
      title: "Vencido",
      items: payables.filter((item) =>
        OVERDUE_NOTICE_DAYS.includes(-item.daysUntilDue),
      ),
    },
  ].filter((section) => section.items.length > 0);
  if (sections.length === 0) return null;

  const blocks = sections.map(({ title, items }) => {
    const hidden = items.length - MAX_ITEMS_PER_SECTION;
    return [
      `<b>${title}</b>`,
      ...items.slice(0, MAX_ITEMS_PER_SECTION).map(itemLine),
      ...(hidden > 0 ? [`e mais ${hidden}`] : []),
    ].join("\n");
  });
  const link = appUrl
    ? [`<a href="${escapeHtml(appUrl)}">Abrir o Tucano</a>`]
    : [];
  return [...blocks, ...link].join("\n\n");
}

export const listTargets = internalQuery({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, args) => {
    const { page, isDone, continueCursor } = await ctx.db
      .query("users")
      .withIndex("by_telegram_id", (q) => q.gt("telegramId", ""))
      .paginate(args.paginationOpts);
    return { userIds: page.map((user) => user._id), isDone, continueCursor };
  },
});

export const claimNotice = internalMutation({
  args: { userId: v.id("users"), nowMs: v.number() },
  returns: v.union(
    v.null(),
    v.object({ telegramId: v.string(), text: v.string() }),
  ),
  handler: async (ctx, { userId, nowMs }) => {
    const user = await ctx.db.get(userId);
    const today = todayIso(nowMs);
    if (
      !user?.telegramId ||
      user.dueNoticeEnabled === false ||
      user.lastDueNoticeDate === today
    )
      return null;
    const { payables } = await listUpcomingForUser(
      ctx,
      userId,
      { days: 1 },
      nowMs,
    );
    const text = buildDueNoticeMessage(
      payables,
      process.env.APP_URL ?? process.env.SITE_URL,
    );
    if (!text) return null;
    await ctx.db.patch(userId, { lastDueNoticeDate: today });
    return { telegramId: user.telegramId, text };
  },
});

export const releaseNotice = internalMutation({
  args: { userId: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { userId }) => {
    await ctx.db.patch(userId, { lastDueNoticeDate: undefined });
    return null;
  },
});

export const sendDailyDueNotice = internalAction({
  args: { nowMs: v.optional(v.number()) },
  returns: v.object({ notified: v.number(), failed: v.number() }),
  handler: async (ctx, args): Promise<{ notified: number; failed: number }> => {
    const nowMs = args.nowMs ?? Date.now();
    let notified = 0;
    let failed = 0;

    const notify = async (userId: Id<"users">): Promise<void> => {
      const notice: { telegramId: string; text: string } | null =
        await ctx.runMutation(internal.dueNotices.claimNotice, {
          userId,
          nowMs,
        });
      if (!notice) return;
      const sent = await sendTelegramMessage(
        Number(notice.telegramId),
        notice.text,
      ).catch(() => false);
      if (sent) {
        notified++;
        return;
      }
      failed++;
      await ctx.runMutation(internal.dueNotices.releaseNotice, { userId });
    };

    let cursor: string | null = null;
    for (;;) {
      const targets: {
        userIds: Id<"users">[];
        isDone: boolean;
        continueCursor: string;
      } = await ctx.runQuery(internal.dueNotices.listTargets, {
        paginationOpts: { numItems: TARGETS_PER_PAGE, cursor },
      });
      for (const userId of targets.userIds) {
        try {
          await notify(userId);
        } catch {
          failed++;
        }
      }
      if (targets.isDone) break;
      cursor = targets.continueCursor;
    }

    if (failed > 0)
      console.error(`Aviso de vencimentos: ${failed} envio(s) falharam.`);
    return { notified, failed };
  },
});
