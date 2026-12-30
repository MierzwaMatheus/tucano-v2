import { v } from "convex/values";
import { internal } from "../_generated/api";
import {
  READ,
  WRITE,
  destructive,
  readOnly,
  tool,
  type McpToolSet,
} from "../lib/mcpTool";

export const widgetTools: McpToolSet = {
  list_widgets: tool({
    title: "Widgets conectados",
    description:
      "Celulares Android que mostram os limites do mês na tela inicial, com a data da conexão e do último uso.",
    args: {},
    annotations: readOnly,
    scope: READ,
    handler: async (ctx, _args, user) =>
      ctx.runQuery(internal.mcpWidget.handlers.mcpListWidgets, {
        userId: user.userId,
      }),
  }),
  disconnect_widget: tool({
    title: "Desconectar widget",
    description:
      "Corta o acesso de um widget na hora (widget = id de list_widgets). Para voltar, é preciso conectar de novo no celular. Confirme antes.",
    args: { widget: v.string() },
    annotations: destructive,
    scope: WRITE,
    handler: async (ctx, args, user) =>
      ctx.runMutation(internal.mcpWidget.handlers.mcpDisconnectWidget, {
        userId: user.userId,
        ...args,
      }),
  }),
};
