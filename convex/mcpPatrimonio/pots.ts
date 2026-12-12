import { v } from "convex/values";
import { internal } from "../_generated/api";
import {
  destructive,
  READ,
  readOnly,
  tool,
  WRITE,
  write,
  type McpToolSet,
} from "../lib/mcpTool";
import { toReais } from "../lib/mcpHelpers";
import type { NetWorthView, PotMovementView, PotView } from "../patrimonio/types";

const manageAction = v.union(v.literal("create"), v.literal("update"), v.literal("deactivate"));
const potAction = v.union(v.literal("create"), v.literal("update"), v.literal("archive"));
const investmentKind = v.union(
  v.literal("checking"),
  v.literal("savings"),
  v.literal("fixed_income"),
  v.literal("variable_income"),
  v.literal("crypto"),
  v.literal("other"),
);

function movement(m: PotMovementView) {
  return {
    id: m.id,
    type: m.type,
    status: m.status,
    amount: toReais(m.amountCents),
    reason: m.reason,
    releaseAt: m.releaseAt ? new Date(m.releaseAt).toISOString() : null,
  };
}

function potView(p: PotView) {
  return {
    id: p.id,
    name: p.name,
    kind: p.kind,
    status: p.status,
    target: toReais(p.targetCents),
    balance: toReais(p.balanceCents),
    progressPct: p.progressPct,
    isNextInQueue: p.isNextInQueue,
    instantWithdrawal: p.instantWithdrawal,
    pendingMovements: p.pendingMovements.map(movement),
  };
}

function netWorthView(n: NetWorthView) {
  return {
    net: toReais(n.netCents),
    assets: toReais(n.assetsCents),
    debts: toReais(n.debtsCents),
    breakdown: {
      pots: toReais(n.breakdown.potsCents),
      investments: toReais(n.breakdown.investmentsCents),
      checking: toReais(n.breakdown.checkingCents),
      openInvoices: toReais(n.breakdown.openInvoicesCents),
      futureInstallments: toReais(n.breakdown.futureInstallmentsCents),
      loans: toReais(n.breakdown.loansCents),
    },
    investments: n.investments.map((i) => ({
      id: i.id,
      name: i.name,
      kind: i.kind,
      institution: i.institution,
      balance: toReais(i.balanceCents),
    })),
    loans: n.loans.map((l) => ({
      id: l.id,
      name: l.name,
      lender: l.lender,
      balance: toReais(l.balanceCents),
      monthlyPayment: l.monthlyPaymentCents === null ? null : toReais(l.monthlyPaymentCents),
      remainingInstallments: l.remainingInstallments,
    })),
    history: n.history.map((h) => ({
      month: `${h.year}-${String(h.month).padStart(2, "0")}`,
      net: toReais(h.netCents),
    })),
  };
}

export const potTools: McpToolSet = {
  list_pots: tool({
    title: "Potes",
    description:
      "Potes de poupança: reserva de emergência e metas, com saldo, alvo, progresso, o próximo da fila e retiradas esperando. A reserva é criada na primeira vez que a pessoa abre a tela, cria uma meta ou guarda dinheiro; o alvo dela é recalculado a cada leitura.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) => {
      const pots = await ctx.runQuery(internal.patrimonio.pots.mcpList, { userId: user.userId });
      return pots.map(potView);
    },
  }),
  manage_pot: tool({
    title: "Criar, editar ou arquivar meta",
    description:
      "Cria uma meta (name + target em reais), renomeia ou muda o alvo de um pote (pot por nome ou id) ou arquiva (archive; só sem saldo). A primeira meta nasce ativa, as outras na fila. O alvo da reserva é calculado. Confirme antes de arquivar.",
    args: {
      action: potAction,
      pot: v.optional(v.string()),
      name: v.optional(v.string()),
      target: v.optional(v.number()),
    },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.pots.mcpManagePot, { userId: user.userId, ...args }),
  }),
  set_active_goal: tool({
    title: "Escolher a meta ativa",
    description: "Define qual meta é a ativa (só uma por vez); a que estava ativa volta para a fila.",
    args: { goal: v.string() },
    annotations: { ...write, idempotentHint: true },
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.pots.mcpSetActiveGoal, { userId: user.userId, ...args }),
  }),
  add_deposit: tool({
    title: "Guardar dinheiro num pote",
    description:
      "Registra um depósito manual (amount em reais) num pote, para dinheiro guardado fora da sala de espera. Soma no saldo na hora e dá XP.",
    args: { pot: v.string(), amount: v.number() },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.pots.mcpAddDeposit, { userId: user.userId, ...args }),
  }),
  request_withdrawal: tool({
    title: "Pedir retirada de um pote",
    description:
      'Pede uma retirada (amount em reais) com motivo obrigatório. kind "common" (padrão) espera o prazo da faixa do valor (24h até R$ 100, 72h até R$ 500, 7 dias acima); "emergency" e pote de meta concluída liberam na hora e tiram o saldo. Confirme antes, sem julgar o motivo.',
    args: {
      pot: v.string(),
      amount: v.number(),
      reason: v.string(),
      kind: v.optional(v.union(v.literal("common"), v.literal("emergency"))),
    },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.pots.mcpRequestWithdrawal, {
        userId: user.userId,
        ...args,
      }),
  }),
  cancel_withdrawal: tool({
    title: "Cancelar retirada que espera",
    description:
      "Cancela uma retirada que ainda está na espera (withdrawal = id ou nome do pote). Confirme antes.",
    args: { withdrawal: v.string() },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.pots.mcpCancelWithdrawal, {
        userId: user.userId,
        ...args,
      }),
  }),
  manage_investment: tool({
    title: "Investimentos e conta corrente",
    description:
      'Cria (name, kind, balance em reais, institution opcional), edita (investment por nome ou id) ou desativa um investimento. kind "checking" é a conta corrente. Confirme antes de desativar.',
    args: {
      action: manageAction,
      investment: v.optional(v.string()),
      name: v.optional(v.string()),
      kind: v.optional(investmentKind),
      institution: v.optional(v.string()),
      balance: v.optional(v.number()),
    },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.netWorth.mcpManageInvestment, {
        userId: user.userId,
        ...args,
      }),
  }),
  manage_loan: tool({
    title: "Empréstimos",
    description:
      "Cria (name, balance = saldo devedor em reais; lender, monthlyPayment e remainingInstallments opcionais), edita (loan por nome ou id) ou desativa um empréstimo. Confirme antes de desativar.",
    args: {
      action: manageAction,
      loan: v.optional(v.string()),
      name: v.optional(v.string()),
      lender: v.optional(v.string()),
      balance: v.optional(v.number()),
      monthlyPayment: v.optional(v.number()),
      remainingInstallments: v.optional(v.number()),
    },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.netWorth.mcpManageLoan, {
        userId: user.userId,
        ...args,
      }),
  }),
  update_balances: tool({
    title: "Atualizar saldos em lote",
    description:
      "Atualiza de uma vez os saldos (em reais) de investimentos, conta corrente e empréstimos, por nome ou id. Tudo ou nada: se um nome falhar, nada é gravado. Dá XP uma vez por semana.",
    args: {
      investments: v.optional(v.array(v.object({ investment: v.string(), balance: v.number() }))),
      loans: v.optional(v.array(v.object({ loan: v.string(), balance: v.number() }))),
    },
    annotations: { ...write, idempotentHint: true },
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.netWorth.mcpUpdateBalances, {
        userId: user.userId,
        ...args,
      }),
  }),
  get_net_worth: tool({
    title: "Patrimônio líquido",
    description:
      "Patrimônio líquido = potes + investimentos + conta corrente − faturas em aberto − parcelas futuras − empréstimos, com o detalhamento e a foto de cada mês anterior.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      netWorthView(
        await ctx.runQuery(internal.patrimonio.netWorth.mcpGetNetWorth, { userId: user.userId }),
      ),
  }),
};
