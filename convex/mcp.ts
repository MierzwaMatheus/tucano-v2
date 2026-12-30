import { McpServer } from "@convex-dev/mcp";
import { v } from "convex/values";
import type { ActionCtx, QueryCtx } from "./_generated/server";
import { currentUserId } from "./lib/currentUser";
import { READ, WRITE, destructive, readOnly, tool, write } from "./lib/mcpTool";
import { components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { wishTools } from "./mcpPatrimonio/wishes";
import { potTools } from "./mcpPatrimonio/pots";
import { gameTools } from "./mcpPatrimonio/game";
import { reviewTools } from "./mcpPatrimonio/review";
import { fortressTools } from "./mcpPatrimonio/fortress";
import { recurringTools } from "./mcpRecurring/tools";
import { limitTools } from "./mcpLimits/tools";
import { widgetTools } from "./mcpWidget/tools";
import { upcomingTools } from "./mcpUpcoming/tools";
import { ENVELOPE_RULE, envelopeTools } from "./mcpEnvelopes/tools";

const month = v.optional(v.string());
const entryType = v.union(v.literal("despesa"), v.literal("receita"));
const paidStatus = v.union(v.literal("pago"), v.literal("pendente"));
const manageAction = v.union(
  v.literal("create"),
  v.literal("update"),
  v.literal("deactivate"),
);

const INSTRUCTIONS = `Tucano: finanças pessoais e listas de compras do usuário. Valores em reais (número, ex.: 45.9). Campos que apontam para algo (transaction, card, category, contact, list, item, product) aceitam o id ou o nome (ou parte dele). Unidade de item: un, kg, g, l, ml. Datas AAAA-MM-DD e meses AAAA-MM; sem informar, vale hoje / o mês atual (fuso de São Paulo).

Como o app se comporta:
- Status padrão de um lançamento: pago se for à vista com data até hoje; pendente se for no cartão ou no futuro. "paid" força.
- Parcelado: o valor informado é o TOTAL, dividido entre os meses. "12x de 100" = amount 1200 com installments 12.
- Recorrente (assinatura, conta fixa ou receita mensal): é um cadastro que lança um mês de cada vez, sempre com 12 meses à frente, até ser pausado, cancelado ou chegar ao fim. Não existe renovação. Reajuste ou troca de cartão: update_recurring, que vale de um mês em diante (padrão: mês atual). Só um mês diferente: edit_transaction. Mês já pago nunca muda.
- Cartão: compra no dia do fechamento ou depois cai na fatura do mês seguinte. Um lançamento pode não estar no mês atual: procure com "month".
- Fatura: o mês dela é o do fechamento. Pagamento parcial não quita lançamento nenhum; receita no cartão é estorno e abate do total. Compra lançada depois da fatura paga reabre só a diferença.
- Vencimento (dueDate): opcional à vista; no cartão é sempre o da fatura. Trocar data ou cartão em edit_transaction recalcula o mês e o vencimento; em parcela ou recorrência, data e cartão não mudam em um mês só.
- O que vence primeiro ou está atrasado: list_upcoming. Aviso diário no Telegram, às 8h: get_due_notice e set_due_notice.
- Limite por categoria: list_category_limits, get_category_limit e set_category_limit. Conta pela data da compra (não pela fatura), uma parcela por mês, com as contas fixas desde o dia 1º, e recomeça igual todo mês. O Telegram avisa sozinho, depois de um gasto novo, aos 80% e ao passar do limite, uma vez por mês cada.
- Widget dos limites na tela inicial do Android: list_widgets mostra os celulares conectados e disconnect_widget corta um deles (confirme antes). Conectar é só pelo celular.
- Nome ambíguo ou não encontrado volta como erro com as opções e nada é gravado: escolha a opção certa ou pergunte ao usuário.
- Lista de compras: marcar o ÚLTIMO item como comprado conclui a lista e lança a despesa sozinho. Não lance essa compra de novo com add_transaction. Desmarcar um item ou reabrir a lista apaga essa despesa.
- complete_shopping_list lança o total da lista (todos os itens, comprados ou não). Editar ou apagar item de lista concluída atualiza a despesa dela. Apagar uma lista não apaga a despesa que ela lançou.
- Item sem preço herda o último preço, unidade e marca do catálogo; produto novo sem preço entra com R$ 0,00 (avise o usuário).
- Envelope: agrupa os lançamentos de um mesmo evento (ex. "Saída 13/12", "Natal em família"), com um tipo (ex. "Saída com amigos") para somar e tirar a média no ano; total líquido = despesas menos receitas, e parcelado entra e sai inteiro. Podem existir vários envelopes abertos ao mesmo tempo.
- Nenhum lançamento entra num envelope sozinho: só vincule (parâmetro envelope de add_transaction, link_transactions) quando o usuário citar o envelope. Se um gasto que ele está lançando parecer de um envelope ABERTO (compare nome, descrição, tipo e data com list_envelopes), SUGIRA ("Isso parece da Saída 13/12, acrescento no envelope?") e só vincule depois do sim. Apagar envelope só desvincula os lançamentos.
- Contatos: só despesa PENDENTE vinculada vira "devo" no contato. get_contact_pending gera o Pix copia e cola; ele não marca nada como pago.

Patrimônio (sala de espera, potes e jogo):
- Sala de espera: toda vontade de compra espera pela faixa do valor: até R$ 100 → 24h; de R$ 100 a R$ 500 → 72h; acima de R$ 500 → 7 dias.
- Desistir sugere transferir o valor inteiro para o pote da vez (mínimo 10% do valor). Só conta depois que o usuário confirma a transferência. "Ainda quero" é compra normal, sem punição.
- Fila de potes: primeiro a reserva de emergência até 6 vezes o gasto médio mensal; depois a meta ativa (uma só).
- Retirada comum espera o prazo da faixa do valor; reserva de emergência e meta concluída liberam na hora. Toda retirada registra o motivo.
- XP do herói nunca cai, e o construído da fortaleza também não.
- Confirme com o usuário ANTES de: retirada, concluir meta e abrir baú com pergaminho. Não invente valor, pote nem gatilho: pergunte o que faltar.

Confirme com o usuário ANTES de: apagar qualquer coisa, pagar fatura, desfazer pagamento de fatura, concluir ou reabrir lista, desativar cartão, categoria ou contato, pausar ou cancelar recorrência, e lançamentos em lote vindos de arquivo, foto ou extrato (mostre a tabela primeiro). Não invente valor, cartão nem categoria: pergunte o que faltar. Depois de gravar, diga em uma linha o que foi gravado.`;

export const mcp: McpServer<Id<"users">> = new McpServer(components.mcp, {
  name: "tucano",
  title: "Tucano",
  version: "1.0.0",
  instructions: INSTRUCTIONS,
  consentUrl: process.env.MCP_CONSENT_URL ?? "",
  deviceFlow: false,
  scopes: {
    [READ]: "Ver seus lançamentos, cartões, contatos e listas de compras",
    [WRITE]:
      "Lançar, editar, pagar e apagar lançamentos, e mexer em cartões, contatos e listas",
  },
  tools: {
    get_month_summary: tool({
      title: "Resumo do mês",
      description:
        "Totais do mês em reais. income e expense somam tudo; received e paid, só o que já foi recebido ou pago; toReceive e pending, o que falta. balance = recebido menos pago; forecast (previsto) = tudo que entra menos tudo que sai.",
      args: { month },
      returns: v.object({
        month: v.string(),
        income: v.number(),
        expense: v.number(),
        received: v.number(),
        paid: v.number(),
        toReceive: v.number(),
        pending: v.number(),
        balance: v.number(),
        forecast: v.number(),
      }),
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) =>
        ctx.runQuery(internal.mcpTools.monthSummary, {
          userId: user.userId,
          ...args,
        }),
    }),
    list_transactions: tool({
      title: "Lançamentos do mês",
      description:
        "Lista os lançamentos (despesas e receitas) de um mês, com filtros opcionais.",
      args: {
        month,
        type: v.optional(entryType),
        status: v.optional(paidStatus),
        text: v.optional(v.string()),
      },
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) =>
        ctx.runQuery(internal.mcpTools.listTransactions, {
          userId: user.userId,
          ...args,
        }),
    }),
    get_dashboard: tool({
      title: "Painel de dados",
      description:
        "Painel do mês: totais e comparação com a média dos 3 meses anteriores, gastos do mês por categoria, saldo dos últimos 6 meses, variação de preços e itens recorrentes. Todos os valores vêm em CENTAVOS.",
      args: { month },
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) => {
        const data = await ctx.runQuery(internal.mcpTools.dashboard, {
          userId: user.userId,
          ...args,
        });
        return JSON.stringify({ unit: "centavos", ...data });
      },
    }),
    list_cards: tool({
      title: "Cartões",
      description:
        "Cartões de crédito (active false = desativado), com limite usado e disponível, a fatura que pede atenção agora (invoiceToWatch), a atual e a próxima.",
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, _args, user) =>
        ctx.runQuery(internal.mcpTools.listCards, { userId: user.userId }),
    }),
    get_invoice: tool({
      title: "Fatura do cartão",
      description:
        "Fatura de um cartão: situação (aberta, fechada, parcial, paga), total, pago, falta, fechamento, vencimento, pagamentos feitos e lançamentos. Sem month, traz a que pede atenção agora: a fechada mais antiga em aberto ou, sem nenhuma, a atual.",
      args: { card: v.string(), month },
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) =>
        ctx.runQuery(internal.mcpTools.invoice, {
          userId: user.userId,
          ...args,
        }),
    }),
    list_payable_invoices: tool({
      title: "Faturas a pagar",
      description:
        "Faturas com algo a pagar, até a atual, inclusive de meses esquecidos e de cartões desativados. Sem card, olha todos os cartões.",
      args: { card: v.optional(v.string()) },
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) =>
        ctx.runQuery(internal.mcpTools.payableInvoices, {
          userId: user.userId,
          ...args,
        }),
    }),
    list_categories: tool({
      title: "Categorias",
      description: "Categorias ativas (despesa, receita, compras ou todas).",
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, _args, user) =>
        ctx.runQuery(internal.mcpTools.listCategories, { userId: user.userId }),
    }),
    list_contacts: tool({
      title: "Contatos",
      description:
        "Contatos ativos, com chave Pix e o total de despesas pendentes vinculadas.",
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, _args, user) =>
        ctx.runQuery(internal.mcpTools.listContacts, { userId: user.userId }),
    }),
    get_contact_pending: tool({
      title: "Pendências do contato e Pix",
      description:
        "Despesas e receitas pendentes de um contato e o código Pix copia e cola do total das despesas (filtrável por itens). Não marca nada como pago.",
      args: {
        contact: v.string(),
        onlyItems: v.optional(v.array(v.string())),
        exceptItems: v.optional(v.array(v.string())),
        pixDescription: v.optional(v.string()),
      },
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) =>
        ctx.runQuery(internal.mcpTools.contactPending, {
          userId: user.userId,
          ...args,
        }),
    }),
    list_shopping_lists: tool({
      title: "Listas de compras",
      description: "Listas de compras ativas (ou todas, com includeCompleted).",
      args: { includeCompleted: v.optional(v.boolean()) },
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) =>
        ctx.runQuery(internal.mcpTools.listShoppingLists, {
          userId: user.userId,
          ...args,
        }),
    }),
    get_shopping_list: tool({
      title: "Itens da lista",
      description:
        "Uma lista de compras com os itens, preços e o que já foi comprado.",
      args: { list: v.string() },
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) =>
        ctx.runQuery(internal.mcpTools.getShoppingList, {
          userId: user.userId,
          ...args,
        }),
    }),
    search_catalog: tool({
      title: "Catálogo de preços",
      description:
        "Produtos do catálogo com o último preço pago, unidade e marca.",
      args: { text: v.optional(v.string()) },
      annotations: readOnly,
      scope: READ,
      handler: async (ctx, args, user) =>
        ctx.runQuery(internal.mcpTools.searchCatalog, {
          userId: user.userId,
          ...args,
        }),
    }),

    add_transaction: tool({
      title: "Lançar gasto ou receita",
      description:
        `Lança uma despesa ou receita: à vista, no cartão, parcelada (amount = total) ou recorrente (recurring: cria o cadastro, que segue sozinho todo mês). dueDate é o vencimento de conta fora do cartão. envelope (id ou nome) põe o lançamento num envelope; recorrente não entra em envelope. ${ENVELOPE_RULE}`,
      args: {
        type: entryType,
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
      annotations: write,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.addTransaction, {
          userId: user.userId,
          ...args,
        }),
    }),
    edit_transaction: tool({
      title: "Editar lançamento",
      description:
        'Altera nome, valor, descrição, categoria, status, estatísticas, contato, data, cartão ou vencimento ("nenhum" em contact, card ou dueDate tira). Em parcela ou recorrência, data e cartão não mudam.',
      args: {
        transaction: v.string(),
        month,
        name: v.optional(v.string()),
        amount: v.optional(v.number()),
        description: v.optional(v.string()),
        category: v.optional(v.string()),
        status: v.optional(paidStatus),
        inStats: v.optional(v.boolean()),
        contact: v.optional(v.string()),
        date: v.optional(v.string()),
        card: v.optional(v.string()),
        dueDate: v.optional(v.string()),
      },
      annotations: write,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.editTransaction, {
          userId: user.userId,
          ...args,
        }),
    }),
    set_transaction_paid: tool({
      title: "Marcar como pago ou pendente",
      description:
        'Marca um lançamento como pago (paid true) ou volta para pendente.',
      args: { transaction: v.string(), month, paid: v.boolean() },
      annotations: { ...write, idempotentHint: true },
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.setTransactionPaid, {
          userId: user.userId,
          ...args,
        }),
    }),
    delete_transaction: tool({
      title: "Apagar lançamento",
      description:
        "Apaga um lançamento. Com includeFuture: parcelado perde também as próximas parcelas; recorrente é cancelado a partir daquele mês (os meses já pagos ficam). Sem includeFuture, só aquele mês sai e não volta. Confirme antes.",
      args: {
        transaction: v.string(),
        month,
        includeFuture: v.optional(v.boolean()),
      },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.deleteTransaction, {
          userId: user.userId,
          ...args,
        }),
    }),
    pay_invoice: tool({
      title: "Pagar fatura",
      description:
        "Registra um pagamento da fatura. Sem amount, paga tudo o que falta; sem date, vale hoje; sem month, vale a fatura que pede atenção agora. Cobriu o que falta: quita os lançamentos. Não cobriu: a fatura fica parcial. Confirme antes o mês, o valor e a data.",
      args: {
        card: v.string(),
        month,
        amount: v.optional(v.number()),
        date: v.optional(v.string()),
      },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.payInvoice, {
          userId: user.userId,
          ...args,
        }),
    }),
    undo_invoice_payment: tool({
      title: "Desfazer pagamento de fatura",
      description:
        "Desfaz um pagamento de fatura (payment = id que vem em get_invoice) e devolve a pendente o que ele quitou. Confirme antes.",
      args: { payment: v.string() },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.undoInvoicePayment, {
          userId: user.userId,
          ...args,
        }),
    }),
    manage_category: tool({
      title: "Criar, editar ou desativar categoria",
      description:
        "create (name, type), update (category + campos) ou deactivate (category). Desativar: confirme antes.",
      args: {
        action: manageAction,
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
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.manageCategory, {
          userId: user.userId,
          ...args,
        }),
    }),
    manage_card: tool({
      title: "Criar, editar, desativar ou reativar cartão",
      description:
        "create (name, closingDay, paymentDay), update (card + campos; limit 0 tira o limite), deactivate (card) ou reactivate (card). Mudar fechamento ou vencimento vale só para compras novas. Desativar: confirme antes; o resultado diz quanto falta pagar (remaining), e a fatura continua pagável.",
      args: {
        action: v.union(manageAction, v.literal("reactivate")),
        card: v.optional(v.string()),
        name: v.optional(v.string()),
        closingDay: v.optional(v.number()),
        paymentDay: v.optional(v.number()),
        limit: v.optional(v.number()),
        color: v.optional(v.string()),
      },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.manageCard, {
          userId: user.userId,
          ...args,
        }),
    }),
    manage_contact: tool({
      title: "Criar, editar ou desativar contato",
      description:
        "create (name, pixKey opcional), update (contact + campos; removePixKey tira a chave) ou deactivate (contact). A chave Pix é validada; sem pixKeyType, o tipo é detectado. Desativar: confirme antes.",
      args: {
        action: manageAction,
        contact: v.optional(v.string()),
        name: v.optional(v.string()),
        pixKey: v.optional(v.string()),
        pixKeyType: v.optional(
          v.union(
            v.literal("cpf"),
            v.literal("cnpj"),
            v.literal("celular"),
            v.literal("email"),
            v.literal("aleatoria"),
          ),
        ),
        removePixKey: v.optional(v.boolean()),
      },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.manageContact, {
          userId: user.userId,
          ...args,
        }),
    }),
    create_shopping_list: tool({
      title: "Criar lista de compras",
      description:
        "Cria uma lista de compras no mês, com orçamento opcional em reais.",
      args: { name: v.string(), budget: v.optional(v.number()), month },
      annotations: write,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.createShoppingList, {
          userId: user.userId,
          ...args,
        }),
    }),
    edit_shopping_list: tool({
      title: "Editar lista de compras",
      description: "Troca o nome ou o orçamento de uma lista.",
      args: {
        list: v.string(),
        name: v.optional(v.string()),
        budget: v.optional(v.number()),
      },
      annotations: write,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.editShoppingList, {
          userId: user.userId,
          ...args,
        }),
    }),
    complete_shopping_list: tool({
      title: "Concluir lista",
      description:
        "Conclui a lista e lança como despesa o total de todos os itens. Sem card, entra paga no mês da lista; com card, entra pendente na fatura da data (date). category é a categoria da despesa. Confirme antes.",
      args: {
        list: v.string(),
        date: v.optional(v.string()),
        category: v.optional(v.string()),
        card: v.optional(v.string()),
      },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.completeShoppingList, {
          userId: user.userId,
          ...args,
        }),
    }),
    reopen_shopping_list: tool({
      title: "Reabrir lista",
      description:
        "Reabre uma lista concluída e apaga a despesa que ela lançou. Confirme antes.",
      args: { list: v.string() },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.reopenShoppingList, {
          userId: user.userId,
          ...args,
        }),
    }),
    delete_shopping_list: tool({
      title: "Apagar lista",
      description:
        "Apaga a lista e os itens dela (a despesa já lançada fica). Confirme antes.",
      args: { list: v.string() },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.deleteShoppingList, {
          userId: user.userId,
          ...args,
        }),
    }),
    add_shopping_items: tool({
      title: "Adicionar itens à lista",
      description:
        "Adiciona um ou vários itens a uma lista ativa. Sem preço, usa o último do catálogo.",
      args: {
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
      annotations: write,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.addShoppingItems, {
          userId: user.userId,
          ...args,
        }),
    }),
    set_items_purchased: tool({
      title: "Marcar itens como comprados",
      description:
        "Marca (purchased true) ou desmarca itens. Marcar o último conclui a lista e lança a despesa sozinho.",
      args: {
        list: v.string(),
        items: v.array(v.string()),
        purchased: v.boolean(),
      },
      annotations: { ...write, idempotentHint: true },
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.setItemsPurchased, {
          userId: user.userId,
          ...args,
        }),
    }),
    edit_shopping_item: tool({
      title: "Editar item da lista",
      description:
        "Altera nome (name), unidade, quantidade, preço unitário, marca ou categoria de um item.",
      args: {
        list: v.string(),
        item: v.string(),
        name: v.optional(v.string()),
        unit: v.optional(v.string()),
        quantity: v.optional(v.number()),
        price: v.optional(v.number()),
        brand: v.optional(v.string()),
        category: v.optional(v.string()),
      },
      annotations: write,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.editShoppingItem, {
          userId: user.userId,
          ...args,
        }),
    }),
    delete_shopping_item: tool({
      title: "Apagar item da lista",
      description: "Tira um item da lista. Confirme antes.",
      args: { list: v.string(), item: v.string() },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.deleteShoppingItem, {
          userId: user.userId,
          ...args,
        }),
    }),
    delete_catalog_item: tool({
      title: "Apagar produto do catálogo",
      description: "Apaga um produto do catálogo de preços. Confirme antes.",
      args: { product: v.string() },
      annotations: destructive,
      scope: WRITE,
      handler: async (ctx, args, user) =>
        ctx.runMutation(internal.mcpTools.deleteCatalogItem, {
          userId: user.userId,
          ...args,
        }),
    }),
    ...wishTools,
    ...potTools,
    ...gameTools,
    ...reviewTools,
    ...fortressTools,
    ...envelopeTools,
    ...recurringTools,
    ...upcomingTools,
    ...limitTools,
    ...widgetTools,
  },
});

export const { getAuthRequest, authorize, listConnections, revokeConnection } =
  mcp.api({
    getUserId: async (ctx): Promise<Id<"users"> | null> => {
      const c = ctx as unknown as QueryCtx & Partial<Pick<ActionCtx, "runQuery">>;
      if ("db" in c && c.db) return await currentUserId(c);
      return await (ctx as unknown as ActionCtx).runQuery(internal.account.currentUser, {});
    },
  });

export const { createApiKeyForUser } = mcp.internalApi();
