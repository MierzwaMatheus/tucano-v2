import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

crons.daily(
  "patrimonio daily wish notice",
  { hourUTC: 23, minuteUTC: 0 },
  internal.patrimonio.telegram.sendDailyWishNotice,
  {},
);

crons.hourly(
  "patrimonio release withdrawals",
  { minuteUTC: 7 },
  internal.patrimonio.telegram.releaseWithdrawalsAndNotify,
  {},
);

crons.weekly(
  "patrimonio weekly review notice",
  { dayOfWeek: "sunday", hourUTC: 21, minuteUTC: 0 },
  internal.patrimonio.telegram.sendWeeklyReviewNotice,
  {},
);

crons.monthly(
  "patrimonio monthly net worth snapshot",
  { day: 1, hourUTC: 3, minuteUTC: 5 },
  internal.patrimonio.telegram.monthlySnapshot,
  {},
);

crons.daily(
  "patrimonio finish expired seasons",
  { hourUTC: 3, minuteUTC: 15 },
  internal.patrimonio.seasons.finishExpiredSeasons,
  {},
);

crons.daily(
  "generate upcoming recurring occurrences",
  { hourUTC: 3, minuteUTC: 25 },
  internal.recurring.generateUpcoming,
  {},
);

crons.daily(
  "daily due date notice",
  { hourUTC: 11, minuteUTC: 0 },
  internal.dueNotices.sendDailyDueNotice,
  {},
);

export default crons;
