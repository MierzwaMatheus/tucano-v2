import { v } from "convex/values";
import { internal } from "../_generated/api";
import { parseDate, toCents } from "../lib/mcpHelpers";
import { READ, WRITE, readOnly, tool, write, type McpToolSet } from "../lib/mcpTool";

export const gameTools: McpToolSet = {
  get_hero: tool({
    title: "Herói",
    description:
      "Nível, XP, quanto falta para o próximo nível, encontros vencidos na temporada ativa (vontades desistidas ou pagas com pergaminho) e os últimos ganhos de XP. O XP nunca cai.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.hero.getHeroInternal, { userId: user.userId }),
  }),
  get_bestiary: tool({
    title: "Bestiário",
    description:
      "Criaturas por gatilho de vontade (tédio, estresse, anúncio, outro): quantas vontades apareceram, quantas ele segurou (desistiu ou usou pergaminho) e quantas comprou, nos últimos 7 dias (weekEntries) e na temporada ativa (entries; sem temporada, desde sempre), mais o maior vilão da semana. Valores em CENTAVOS. Fale sem culpa nem bronca.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.bestiary.getBestiaryInternal, { userId: user.userId }),
  }),
  list_rewards: tool({
    title: "Inventário do baú",
    description:
      "Prêmios que saíram nos baús: itens, decorações e capítulos (inventory), pergaminhos de compra livre ainda não usados (scrolls, com o teto em maxCents) e quanto resta da verba de diversão do mês para pergaminhos (funBudgetLeftCents). Valores em CENTAVOS.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.chest.listRewardsInternal, { userId: user.userId }),
  }),
  manage_season: tool({
    title: "Criar, editar ou encerrar temporada",
    description:
      "Temporadas de 3 meses com chefe, capítulos e itens. create: title e boss obrigatórios; startsAt AAAA-MM-DD (sem informar, hoje); termina 3 meses depois; number opcional (sem informar, a próxima); só uma ativa por vez. update: muda título, chefe, capítulos ou itens da temporada ativa (capítulos já desbloqueados continuam desbloqueados na mesma posição). finish: encerra a ativa e grava o resumo no livro de crônicas. O conteúdo (título, chefe, capítulos, itens) vem do usuário: não invente, pergunte o que faltar. Confirme com o usuário antes de encerrar.",
    args: {
      action: v.union(v.literal("create"), v.literal("update"), v.literal("finish")),
      number: v.optional(v.number()),
      title: v.optional(v.string()),
      boss: v.optional(v.string()),
      startsAt: v.optional(v.string()),
      chapters: v.optional(v.array(v.object({ title: v.string(), text: v.string() }))),
      items: v.optional(
        v.array(v.object({ name: v.string(), description: v.optional(v.string()) })),
      ),
    },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, { startsAt, ...args }, user) =>
      ctx.runMutation(internal.patrimonio.seasons.manageSeasonInternal, {
        userId: user.userId,
        ...args,
        ...(startsAt !== undefined ? { startsAt: parseDate(startsAt).ms } : {}),
      }),
  }),
  get_active_season: tool({
    title: "Temporada ativa",
    description:
      "A temporada em andamento: chefe, capítulos (unlockedAt diz se já saiu no baú; capítulo bloqueado ainda não foi lido por ele), itens e prêmios já obtidos. Devolve null se não houver temporada ativa.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.seasons.getActiveSeasonInternal, { userId: user.userId }),
  }),
  get_chronicle: tool({
    title: "Livro de crônicas",
    description:
      "Temporadas já encerradas, da mais recente para a mais antiga, com o resumo de cada uma (guardado nos potes, encontros vencidos, gatilho mais frequente e nível do herói).",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.seasons.getChronicleInternal, { userId: user.userId }),
  }),
  get_patrimonio_settings: tool({
    title: "Ajustes do Patrimônio",
    description:
      "Verba de diversão do mês, teto do pergaminho de compra livre, meses da reserva de emergência, custo básico do mês, gasto médio mensal (últimos 3 meses fechados), a base usada no alvo (reserveBasis: essential = custo básico, average = gasto médio) e o alvo da reserva. Valores em CENTAVOS.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.patrimonio.settings.getSettingsInternal, { userId: user.userId }),
  }),
  update_patrimonio_settings: tool({
    title: "Mudar ajustes do Patrimônio",
    description:
      "Muda só o que vier. funBudget: verba de diversão do mês, em reais (de onde saem os pergaminhos; 0 desliga os pergaminhos). scrollMax: teto de cada pergaminho, em reais (0 desliga; não pode passar da verba). reserveMonths: meses que a reserva de emergência cobre (1 a 24; padrão 6). essentialMonthly: custo básico do mês em reais (aluguel, contas, compras e uma folga); com ele, a reserva = custo básico × meses; 0 volta ao gasto médio dos últimos 3 meses. Não invente valores: pergunte ao usuário.",
    args: {
      funBudget: v.optional(v.number()),
      scrollMax: v.optional(v.number()),
      reserveMonths: v.optional(v.number()),
      essentialMonthly: v.optional(v.number()),
    },
    annotations: write,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.patrimonio.settings.updateSettingsInternal, {
        userId: user.userId,
        ...(args.funBudget !== undefined
          ? { funBudgetCents: toCents(args.funBudget, "Verba de diversão") }
          : {}),
        ...(args.scrollMax !== undefined
          ? { scrollMaxCents: toCents(args.scrollMax, "Teto do pergaminho") }
          : {}),
        ...(args.reserveMonths !== undefined ? { reserveMonths: args.reserveMonths } : {}),
        ...(args.essentialMonthly !== undefined
          ? { essentialMonthlyCents: toCents(args.essentialMonthly, "Custo básico do mês") }
          : {}),
      }),
  }),
};
