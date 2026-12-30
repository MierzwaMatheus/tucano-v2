/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as account from "../account.js";
import type * as aiAgent from "../aiAgent.js";
import type * as auth from "../auth.js";
import type * as categories from "../categories.js";
import type * as categoryLimits from "../categoryLimits.js";
import type * as contacts from "../contacts.js";
import type * as creditCards from "../creditCards.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as dueNotices from "../dueNotices.js";
import type * as envelopes from "../envelopes.js";
import type * as gatekeyRevocations from "../gatekeyRevocations.js";
import type * as http from "../http.js";
import type * as invoices from "../invoices.js";
import type * as lib_budgetMonth from "../lib/budgetMonth.js";
import type * as lib_currentUser from "../lib/currentUser.js";
import type * as lib_dueDate from "../lib/dueDate.js";
import type * as lib_envelopeRefs from "../lib/envelopeRefs.js";
import type * as lib_gatekey from "../lib/gatekey.js";
import type * as lib_gatekeyServer from "../lib/gatekeyServer.js";
import type * as lib_mcpHelpers from "../lib/mcpHelpers.js";
import type * as lib_mcpTool from "../lib/mcpTool.js";
import type * as lib_monthTotals from "../lib/monthTotals.js";
import type * as lib_ownership from "../lib/ownership.js";
import type * as lib_patrimonio from "../lib/patrimonio.js";
import type * as lib_period from "../lib/period.js";
import type * as lib_pix from "../lib/pix.js";
import type * as lib_recurrence from "../lib/recurrence.js";
import type * as lib_widgetCrypto from "../lib/widgetCrypto.js";
import type * as mcp from "../mcp.js";
import type * as mcpEnvelopes_handlers from "../mcpEnvelopes/handlers.js";
import type * as mcpEnvelopes_tools from "../mcpEnvelopes/tools.js";
import type * as mcpLimits_handlers from "../mcpLimits/handlers.js";
import type * as mcpLimits_tools from "../mcpLimits/tools.js";
import type * as mcpPatrimonio_fortress from "../mcpPatrimonio/fortress.js";
import type * as mcpPatrimonio_game from "../mcpPatrimonio/game.js";
import type * as mcpPatrimonio_pots from "../mcpPatrimonio/pots.js";
import type * as mcpPatrimonio_review from "../mcpPatrimonio/review.js";
import type * as mcpPatrimonio_wishes from "../mcpPatrimonio/wishes.js";
import type * as mcpRecurring_handlers from "../mcpRecurring/handlers.js";
import type * as mcpRecurring_tools from "../mcpRecurring/tools.js";
import type * as mcpTools from "../mcpTools.js";
import type * as mcpUpcoming_handlers from "../mcpUpcoming/handlers.js";
import type * as mcpUpcoming_tools from "../mcpUpcoming/tools.js";
import type * as mcpWidget_handlers from "../mcpWidget/handlers.js";
import type * as mcpWidget_tools from "../mcpWidget/tools.js";
import type * as patrimonio_bestiary from "../patrimonio/bestiary.js";
import type * as patrimonio_chest from "../patrimonio/chest.js";
import type * as patrimonio_core from "../patrimonio/core.js";
import type * as patrimonio_fortress from "../patrimonio/fortress.js";
import type * as patrimonio_gameClock from "../patrimonio/gameClock.js";
import type * as patrimonio_gameViews from "../patrimonio/gameViews.js";
import type * as patrimonio_hero from "../patrimonio/hero.js";
import type * as patrimonio_netWorth from "../patrimonio/netWorth.js";
import type * as patrimonio_pots from "../patrimonio/pots.js";
import type * as patrimonio_review from "../patrimonio/review.js";
import type * as patrimonio_seasons from "../patrimonio/seasons.js";
import type * as patrimonio_settings from "../patrimonio/settings.js";
import type * as patrimonio_telegram from "../patrimonio/telegram.js";
import type * as patrimonio_types from "../patrimonio/types.js";
import type * as patrimonio_wishes from "../patrimonio/wishes.js";
import type * as productCatalog from "../productCatalog.js";
import type * as recurring from "../recurring.js";
import type * as recurringMigration from "../recurringMigration.js";
import type * as router from "../router.js";
import type * as shoppingItems from "../shoppingItems.js";
import type * as shoppingLists from "../shoppingLists.js";
import type * as storage from "../storage.js";
import type * as telegramAudio from "../telegramAudio.js";
import type * as telegramEnvelopes from "../telegramEnvelopes.js";
import type * as telegramHelpers from "../telegramHelpers.js";
import type * as telegramUseCases from "../telegramUseCases.js";
import type * as telegramWebhook from "../telegramWebhook.js";
import type * as transactions from "../transactions.js";
import type * as upcoming from "../upcoming.js";
import type * as users from "../users.js";
import type * as widget from "../widget.js";
import type * as widgetHttp from "../widgetHttp.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  account: typeof account;
  aiAgent: typeof aiAgent;
  auth: typeof auth;
  categories: typeof categories;
  categoryLimits: typeof categoryLimits;
  contacts: typeof contacts;
  creditCards: typeof creditCards;
  crons: typeof crons;
  dashboard: typeof dashboard;
  dueNotices: typeof dueNotices;
  envelopes: typeof envelopes;
  gatekeyRevocations: typeof gatekeyRevocations;
  http: typeof http;
  invoices: typeof invoices;
  "lib/budgetMonth": typeof lib_budgetMonth;
  "lib/currentUser": typeof lib_currentUser;
  "lib/dueDate": typeof lib_dueDate;
  "lib/envelopeRefs": typeof lib_envelopeRefs;
  "lib/gatekey": typeof lib_gatekey;
  "lib/gatekeyServer": typeof lib_gatekeyServer;
  "lib/mcpHelpers": typeof lib_mcpHelpers;
  "lib/mcpTool": typeof lib_mcpTool;
  "lib/monthTotals": typeof lib_monthTotals;
  "lib/ownership": typeof lib_ownership;
  "lib/patrimonio": typeof lib_patrimonio;
  "lib/period": typeof lib_period;
  "lib/pix": typeof lib_pix;
  "lib/recurrence": typeof lib_recurrence;
  "lib/widgetCrypto": typeof lib_widgetCrypto;
  mcp: typeof mcp;
  "mcpEnvelopes/handlers": typeof mcpEnvelopes_handlers;
  "mcpEnvelopes/tools": typeof mcpEnvelopes_tools;
  "mcpLimits/handlers": typeof mcpLimits_handlers;
  "mcpLimits/tools": typeof mcpLimits_tools;
  "mcpPatrimonio/fortress": typeof mcpPatrimonio_fortress;
  "mcpPatrimonio/game": typeof mcpPatrimonio_game;
  "mcpPatrimonio/pots": typeof mcpPatrimonio_pots;
  "mcpPatrimonio/review": typeof mcpPatrimonio_review;
  "mcpPatrimonio/wishes": typeof mcpPatrimonio_wishes;
  "mcpRecurring/handlers": typeof mcpRecurring_handlers;
  "mcpRecurring/tools": typeof mcpRecurring_tools;
  mcpTools: typeof mcpTools;
  "mcpUpcoming/handlers": typeof mcpUpcoming_handlers;
  "mcpUpcoming/tools": typeof mcpUpcoming_tools;
  "mcpWidget/handlers": typeof mcpWidget_handlers;
  "mcpWidget/tools": typeof mcpWidget_tools;
  "patrimonio/bestiary": typeof patrimonio_bestiary;
  "patrimonio/chest": typeof patrimonio_chest;
  "patrimonio/core": typeof patrimonio_core;
  "patrimonio/fortress": typeof patrimonio_fortress;
  "patrimonio/gameClock": typeof patrimonio_gameClock;
  "patrimonio/gameViews": typeof patrimonio_gameViews;
  "patrimonio/hero": typeof patrimonio_hero;
  "patrimonio/netWorth": typeof patrimonio_netWorth;
  "patrimonio/pots": typeof patrimonio_pots;
  "patrimonio/review": typeof patrimonio_review;
  "patrimonio/seasons": typeof patrimonio_seasons;
  "patrimonio/settings": typeof patrimonio_settings;
  "patrimonio/telegram": typeof patrimonio_telegram;
  "patrimonio/types": typeof patrimonio_types;
  "patrimonio/wishes": typeof patrimonio_wishes;
  productCatalog: typeof productCatalog;
  recurring: typeof recurring;
  recurringMigration: typeof recurringMigration;
  router: typeof router;
  shoppingItems: typeof shoppingItems;
  shoppingLists: typeof shoppingLists;
  storage: typeof storage;
  telegramAudio: typeof telegramAudio;
  telegramEnvelopes: typeof telegramEnvelopes;
  telegramHelpers: typeof telegramHelpers;
  telegramUseCases: typeof telegramUseCases;
  telegramWebhook: typeof telegramWebhook;
  transactions: typeof transactions;
  upcoming: typeof upcoming;
  users: typeof users;
  widget: typeof widget;
  widgetHttp: typeof widgetHttp;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  mcp: import("@convex-dev/mcp/_generated/component.js").ComponentApi<"mcp">;
};
