import { internal } from "../_generated/api";
import type { McpToolSet } from "../lib/mcpTool";
import { READ, readOnly, tool } from "../lib/mcpTool";
import { describeFortress } from "../patrimonio/fortress";

export const fortressTools: McpToolSet = {
  get_fortress: tool({
    title: "Fortaleza",
    description:
      "Estado da fortaleza do Patrimônio em texto: muralhas (reserva de emergência, construído e saldo atual), uma torre por meta (concluída, em obra ou em planta), cofre (soma dos saldos dos potes) e decorações obtidas.",
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) => {
      const view = await ctx.runQuery(internal.patrimonio.fortress.getFortressForAgent, {
        userId: user.userId,
      });
      return describeFortress(view);
    },
  }),
};
