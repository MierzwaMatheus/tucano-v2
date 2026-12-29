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
- **Totais do mês**: só por `convex/lib/monthTotals.ts`. Saldo = recebido − pago. Previsto = tudo que entra − tudo que sai.
- **Gravar lançamento**: tela, MCP, bot e lista de compras passam por `addTransactionForUser`.
- **Períodos e datas**: só por `convex/lib/period.ts`.
- Função nova na tela leva a tool MCP junto, com valores em reais.
