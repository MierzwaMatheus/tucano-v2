# Finanças: recorrências, faturas e vencimentos

## Regras
- **Recorrência**: `recurringRules` é o cadastro. Os meses continuam em `transactions`, com `recurringRuleId`, gerados até 12 meses à frente (o mês atual conta). Geração idempotente: uma ocorrência por regra e mês.
- **Alteração**: vale de um mês em diante. Só muda ocorrência pendente e sem `isRuleOverride`. Pago nunca muda. Cada campo alterado grava uma linha em `recurringRuleChanges`.
- **Editar um mês só**: marca `isRuleOverride`.
- **Pausar ou cancelar**: apaga as pendentes a partir do mês informado; pagas ficam. Retomar volta a gerar do mês informado.
- **Renovação**: deixa de existir. Regra ativa segue sozinha até ser cancelada ou chegar ao fim.
- **Fatura**: período = cartão + competência (mês em que fecha). Situação é calculada: aberta, fechada, parcial, paga. `invoicePayments` guarda cada pagamento.
- **Pagamento**: cobriu o que falta, quita os lançamentos pendentes e guarda quais foram em `settledIds`; não cobriu, fica parcial e nada é quitado. Sem juros nem rolagem inventados. Desfazer devolve `settledIds` a pendente.
- **Vencimento**: `transactions.dueDate`. No cartão, é o vencimento da fatura. Datas sempre no fuso de São Paulo.
- **Vencimento efetivo**: só por `effectiveDueDate` (`convex/lib/dueDate.ts`): `dueDate`; sem ele, o da fatura no cartão; em recorrente e parcela, o dia de `date` dentro da competência; no resto, `date`. O backend entrega pronto em `listByPeriodForUser`; a tela não recalcula.
- **Próximos vencimentos**: `convex/upcoming.ts`. Contas uma a uma e uma linha por fatura, com o valor que falta; receitas à parte. Olha as competências de 3 meses atrás até um mês depois do prazo pedido (até 60 dias). Mais antigo que isso continua no mês dele e na tela de cartões.
- **Aviso no Telegram**: `convex/dueNotices.ts`, todo dia às 11:00 UTC. Uma mensagem com contas e faturas que vencem hoje, amanhã ou venceram há 1, 3 ou 7 dias. `users.lastDueNoticeDate` impede repetir no dia; envio que falha libera nova tentativa. `users.dueNoticeEnabled` ausente = ligado.
- **Totais do mês**: só por `convex/lib/monthTotals.ts`. Saldo = recebido − pago. Previsto = tudo que entra − tudo que sai.
- **Gravar lançamento**: tela, MCP, bot e lista de compras passam por `addTransactionForUser`.
- **Períodos e datas**: só por `convex/lib/period.ts`.
- **Limite por categoria**: `convex/categoryLimits.ts`. O mês do gasto sai só de `budgetMonth` (`convex/lib/budgetMonth.ts`): data da compra, não a fatura; parcela N conta N-1 meses depois; recorrência conta no mês da cobrança. `categoryLimitChanges` guarda cada mudança (`null` tira o limite), que vale do mês atual em diante. Recomeça igual todo mês.
- **Aviso de limite**: na hora, depois de gasto novo ou aumentado, aos 80% e ao passar de 100%, uma vez por mês cada (`categoryLimitNotices`). A geração automática das recorrências não avisa. Envio que falha apaga o registro e libera o próximo gasto a avisar.
- **Widget Android dos limites**: `android-widget/` (Java puro; `./build.sh prod` gera o APK, `VERSION=2` para atualizar; a chave de assinatura fica em `~/Android/keys`, fora do repo, e sem ela não dá para atualizar o app instalado). Conecta uma vez em `/widget` (`convex/widget.ts`), recebe um token que só lê `/widget/limits` e é cortado em Ajustes ou por `disconnect_widget`.
- Função nova na tela leva a tool MCP junto, com valores em reais.
