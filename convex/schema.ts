import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { authTables } from "@convex-dev/auth/server";

const applicationTables = {
  /** Conta do GateKey (`sub`) ligada a uma conta do Tucano. */
  gatekeyAccounts: defineTable({
    sub: v.string(),
    userId: v.id("users"),
    linkedAt: v.number(),
  })
    .index("by_sub", ["sub"])
    .index("by_user", ["userId"]),

  /** Aviso de corte imediato do GateKey: tokens da pessoa com `gv` menor que este são recusados. */
  gatekeyRevocations: defineTable({
    sub: v.string(),
    gv: v.number(),
    revokedAt: v.number(),
  }).index("by_sub", ["sub"]),

  widgetCodes: defineTable({
    userId: v.id("users"),
    codeHash: v.string(),
    challenge: v.string(),
    expiresAt: v.number(),
  })
    .index("by_code", ["codeHash"])
    .index("by_user", ["userId"]),

  widgetDevices: defineTable({
    userId: v.id("users"),
    name: v.string(),
    tokenHash: v.string(),
    createdAt: v.number(),
    lastUsedAt: v.optional(v.number()),
  })
    .index("by_token", ["tokenHash"])
    .index("by_user", ["userId"]),

  users: defineTable({
    email: v.string(),
    name: v.optional(v.string()),
    photoUrl: v.optional(v.string()),
    telegramId: v.optional(v.string()),
    dueNoticeEnabled: v.optional(v.boolean()),
    lastDueNoticeDate: v.optional(v.string()),
    createdAt: v.optional(v.number()),
  })
    .index("by_email", ["email"])
    .index("by_name", ["name"])
    .index("by_telegram_id", ["telegramId"]),

  contacts: defineTable({
    userId: v.id("users"),
    name: v.string(),
    pixKey: v.optional(v.string()),
    pixKeyType: v.optional(
      v.union(
        v.literal("cpf"),
        v.literal("cnpj"),
        v.literal("phone"),
        v.literal("email"),
        v.literal("random"),
      ),
    ),
    isActive: v.boolean(),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),

  userPhotos: defineTable({
    userId: v.id("users"),
    storageId: v.id("_storage"),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),
  shoppingLists: defineTable({
    userId: v.id("users"),
    name: v.string(),
    month: v.number(),
    year: v.number(),
    budgetCents: v.number(),
    totalCents: v.number(),
    status: v.union(v.literal("active"), v.literal("completed")),
    completedAt: v.optional(v.number()),
    transactionId: v.optional(v.id("transactions")),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_status", ["userId", "status"])
    .index("by_user_month", ["userId", "year", "month"]),

  productCatalog: defineTable({
    userId: v.id("users"),
    name: v.string(),
    defaultUnit: v.string(),
    defaultBrand: v.optional(v.string()),
    categoryId: v.optional(v.id("categories")),
    lastPriceCents: v.number(),
    priceHistory: v.array(
      v.object({
        priceCents: v.number(),
        date: v.number(),
        listId: v.id("shoppingLists"),
      }),
    ),
    nameLower: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_name", ["userId", "nameLower"]),

  shoppingItems: defineTable({
    listId: v.id("shoppingLists"),
    userId: v.id("users"),
    catalogItemId: v.optional(v.id("productCatalog")),
    name: v.string(),
    unit: v.string(),
    quantity: v.number(),
    unitPriceCents: v.number(),
    totalCents: v.number(),
    brand: v.optional(v.string()),
    categoryId: v.optional(v.id("categories")),
    isPurchased: v.boolean(),
    purchasedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_list", ["listId"])
    .index("by_list_purchased", ["listId", "isPurchased"])
    .index("by_user", ["userId"]),

  transactions: defineTable({
    userId: v.id("users"),
    type: v.union(v.literal("income"), v.literal("expense")),
    name: v.string(),
    description: v.optional(v.string()),
    amountCents: v.number(),
    date: v.number(),
    categoryId: v.optional(v.id("categories")),
    status: v.union(v.literal("pending"), v.literal("paid")),
    isCredit: v.boolean(),
    creditCardId: v.optional(v.id("creditCards")),
    contactId: v.optional(v.id("contacts")),
    envelopeId: v.optional(v.id("envelopes")),
    installmentGroupId: v.optional(v.string()),
    installmentNumber: v.optional(v.number()),
    totalInstallments: v.optional(v.number()),
    isRecurring: v.boolean(),
    isSubscription: v.optional(v.boolean()),
    recurringGroupId: v.optional(v.string()),
    recurringRuleId: v.optional(v.id("recurringRules")),
    isRuleOverride: v.optional(v.boolean()),
    dueDate: v.optional(v.number()),
    includeInStats: v.boolean(),
    competenceMonth: v.number(),
    competenceYear: v.number(),
    createdAt: v.number(),
  })
    .index("by_user_period", ["userId", "competenceYear", "competenceMonth"])
    .index("by_user_type_period", [
      "userId",
      "type",
      "competenceYear",
      "competenceMonth",
    ])
    .index("by_user_contact_status", ["userId", "contactId", "status"])
    .index("by_recurring_group", ["recurringGroupId"])
    .index("by_recurring_rule_period", [
      "recurringRuleId",
      "competenceYear",
      "competenceMonth",
    ])
    .index("by_status_due", ["status", "dueDate"])
    .index("by_installment_group", ["installmentGroupId"])
    .index("by_envelope", ["envelopeId"])
    .index("by_card_period", [
      "creditCardId",
      "competenceYear",
      "competenceMonth",
    ]),

  recurringRules: defineTable({
    userId: v.id("users"),
    type: v.union(v.literal("income"), v.literal("expense")),
    name: v.string(),
    description: v.optional(v.string()),
    amountCents: v.number(),
    categoryId: v.optional(v.id("categories")),
    contactId: v.optional(v.id("contacts")),
    creditCardId: v.optional(v.id("creditCards")),
    isSubscription: v.boolean(),
    includeInStats: v.boolean(),
    dueDay: v.number(),
    startMonth: v.number(),
    startYear: v.number(),
    endMonth: v.optional(v.number()),
    endYear: v.optional(v.number()),
    status: v.union(
      v.literal("active"),
      v.literal("paused"),
      v.literal("cancelled"),
    ),
    legacyGroupId: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user_status", ["userId", "status"])
    .index("by_status", ["status"])
    .index("by_legacy_group", ["legacyGroupId"]),

  recurringRuleChanges: defineTable({
    userId: v.id("users"),
    ruleId: v.id("recurringRules"),
    field: v.string(),
    before: v.optional(v.string()),
    after: v.optional(v.string()),
    fromMonth: v.number(),
    fromYear: v.number(),
    createdAt: v.number(),
  }).index("by_rule", ["ruleId"]),

  invoicePayments: defineTable({
    userId: v.id("users"),
    creditCardId: v.id("creditCards"),
    month: v.number(),
    year: v.number(),
    amountCents: v.number(),
    paidAt: v.number(),
    settledIds: v.array(v.id("transactions")),
    createdAt: v.number(),
  })
    .index("by_card_period", ["creditCardId", "year", "month"])
    .index("by_user_period", ["userId", "year", "month"]),

  envelopeTypes: defineTable({
    userId: v.id("users"),
    name: v.string(),
    nameLower: v.string(),
    isArchived: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_name", ["userId", "nameLower"]),

  envelopes: defineTable({
    userId: v.id("users"),
    typeId: v.id("envelopeTypes"),
    name: v.string(),
    description: v.optional(v.string()),
    date: v.number(),
    year: v.number(),
    status: v.union(v.literal("open"), v.literal("closed")),
    closedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user_status", ["userId", "status"])
    .index("by_user_year_date", ["userId", "year", "date"])
    .index("by_type_year_date", ["typeId", "year", "date"]),

  creditCards: defineTable({
    userId: v.id("users"),
    name: v.string(),
    closingDay: v.number(),
    paymentDay: v.number(),
    creditLimitCents: v.optional(v.number()),
    isEnabled: v.boolean(),
    color: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_user", ["userId"]),

  categories: defineTable({
    userId: v.id("users"),
    name: v.string(),
    type: v.union(
      v.literal("shopping"),
      v.literal("income"),
      v.literal("expense"),
      v.literal("all"),
    ),
    color: v.optional(v.string()),
    icon: v.optional(v.string()),
    isActive: v.boolean(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_type", ["userId", "type"]),

  categoryLimitChanges: defineTable({
    userId: v.id("users"),
    categoryId: v.id("categories"),
    limitCents: v.union(v.number(), v.null()),
    fromMonth: v.number(),
    fromYear: v.number(),
    createdAt: v.number(),
  }).index("by_category_from", ["categoryId", "fromYear", "fromMonth"]),

  categoryLimitNotices: defineTable({
    userId: v.id("users"),
    categoryId: v.id("categories"),
    month: v.number(),
    year: v.number(),
    percent: v.number(),
    createdAt: v.number(),
  }).index("by_category_period", ["categoryId", "year", "month"]),

  wishes: defineTable({
    userId: v.id("users"),
    name: v.string(),
    amountCents: v.number(),
    trigger: v.union(
      v.literal("tedio"),
      v.literal("estresse"),
      v.literal("anuncio"),
      v.literal("outro"),
    ),
    triggerNote: v.optional(v.string()),
    tier: v.union(v.literal("small"), v.literal("medium"), v.literal("large")),
    status: v.union(
      v.literal("waiting"),
      v.literal("due"),
      v.literal("bought"),
      v.literal("given_up"),
      v.literal("scroll"),
    ),
    releaseAt: v.number(),
    resolvedAt: v.optional(v.number()),
    transferredCents: v.optional(v.number()),
    potId: v.optional(v.id("savingsPots")),
    transactionId: v.optional(v.id("transactions")),
    rewardId: v.optional(v.id("rewards")),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_status", ["userId", "status"])
    .index("by_status_release", ["status", "releaseAt"]),

  savingsPots: defineTable({
    userId: v.id("users"),
    name: v.string(),
    kind: v.union(v.literal("emergency"), v.literal("goal")),
    status: v.union(
      v.literal("active"),
      v.literal("queued"),
      v.literal("completed"),
      v.literal("archived"),
    ),
    targetCents: v.number(),
    balanceCents: v.number(),
    builtMaxCents: v.number(),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_kind", ["userId", "kind"])
    .index("by_user_status", ["userId", "status"]),

  potMovements: defineTable({
    userId: v.id("users"),
    potId: v.id("savingsPots"),
    type: v.union(v.literal("deposit"), v.literal("withdrawal")),
    amountCents: v.number(),
    status: v.union(
      v.literal("suggested"),
      v.literal("waiting"),
      v.literal("confirmed"),
      v.literal("cancelled"),
    ),
    source: v.union(
      v.literal("manual"),
      v.literal("wish"),
      v.literal("review"),
    ),
    reason: v.optional(v.string()),
    wishId: v.optional(v.id("wishes")),
    releaseAt: v.optional(v.number()),
    confirmedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_pot", ["potId"])
    .index("by_user_status", ["userId", "status"])
    .index("by_status_release", ["status", "releaseAt"])
    .index("by_wish", ["wishId"]),

  investments: defineTable({
    userId: v.id("users"),
    name: v.string(),
    kind: v.union(
      v.literal("checking"),
      v.literal("savings"),
      v.literal("fixed_income"),
      v.literal("variable_income"),
      v.literal("crypto"),
      v.literal("other"),
    ),
    institution: v.optional(v.string()),
    balanceCents: v.number(),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_kind", ["userId", "kind"]),

  loans: defineTable({
    userId: v.id("users"),
    name: v.string(),
    lender: v.optional(v.string()),
    balanceCents: v.number(),
    monthlyPaymentCents: v.optional(v.number()),
    remainingInstallments: v.optional(v.number()),
    isActive: v.boolean(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  netWorthSnapshots: defineTable({
    userId: v.id("users"),
    year: v.number(),
    month: v.number(),
    potsCents: v.number(),
    investmentsCents: v.number(),
    checkingCents: v.number(),
    openInvoicesCents: v.number(),
    futureInstallmentsCents: v.number(),
    loansCents: v.number(),
    assetsCents: v.number(),
    debtsCents: v.number(),
    netCents: v.number(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_month", ["userId", "year", "month"]),

  heroProgress: defineTable({
    userId: v.id("users"),
    xp: v.number(),
    level: v.number(),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  xpEvents: defineTable({
    userId: v.id("users"),
    action: v.union(
      v.literal("wish_registered"),
      v.literal("wish_held"),
      v.literal("wish_given_up"),
      v.literal("transfer_confirmed"),
      v.literal("balances_updated"),
      v.literal("review_done"),
      v.literal("chest_opened"),
      v.literal("goal_completed"),
      v.literal("reserve_completed"),
    ),
    xp: v.number(),
    refId: v.string(),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_ref", ["userId", "refId"]),

  weeklyReviews: defineTable({
    userId: v.id("users"),
    weekStart: v.string(),
    status: v.union(v.literal("open"), v.literal("done")),
    transfersConfirmedAt: v.optional(v.number()),
    balancesUpdatedAt: v.optional(v.number()),
    bestiarySeenAt: v.optional(v.number()),
    chestOpenedAt: v.optional(v.number()),
    rewardId: v.optional(v.id("rewards")),
    completedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_week", ["userId", "weekStart"]),

  rewards: defineTable({
    userId: v.id("users"),
    kind: v.union(
      v.literal("item"),
      v.literal("decoration"),
      v.literal("chapter"),
      v.literal("scroll"),
    ),
    name: v.string(),
    description: v.optional(v.string()),
    seasonId: v.optional(v.id("seasons")),
    reviewId: v.optional(v.id("weeklyReviews")),
    maxCents: v.optional(v.number()),
    usedAt: v.optional(v.number()),
    wishId: v.optional(v.id("wishes")),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_kind", ["userId", "kind"]),

  seasons: defineTable({
    userId: v.id("users"),
    number: v.number(),
    title: v.string(),
    boss: v.string(),
    status: v.union(v.literal("active"), v.literal("finished")),
    startsAt: v.number(),
    endsAt: v.number(),
    chapters: v.array(
      v.object({
        title: v.string(),
        text: v.string(),
        unlockedAt: v.optional(v.number()),
      }),
    ),
    items: v.array(
      v.object({
        name: v.string(),
        description: v.optional(v.string()),
      }),
    ),
    chronicle: v.array(
      v.object({
        at: v.number(),
        text: v.string(),
      }),
    ),
    createdAt: v.number(),
  })
    .index("by_user", ["userId"])
    .index("by_user_number", ["userId", "number"])
    .index("by_user_status", ["userId", "status"]),

  patrimonioSettings: defineTable({
    userId: v.id("users"),
    funBudgetCents: v.number(),
    scrollMaxCents: v.number(),
    reserveMonths: v.number(),
    essentialMonthlyCents: v.optional(v.number()),
    updatedAt: v.number(),
  }).index("by_user", ["userId"]),

  conversationContext: defineTable({
    userId: v.id("users"),
    messages: v.array(
      v.object({
        role: v.union(v.literal("user"), v.literal("assistant")),
        content: v.string(),
        timestamp: v.number(),
      }),
    ),
    lastMessageAt: v.number(),
  }).index("by_user", ["userId"]),
};

export default defineSchema({
  ...authTables,
  ...applicationTables,
});
