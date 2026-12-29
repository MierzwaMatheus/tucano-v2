import { httpAction, type ActionCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import { answerMessage } from "./aiAgent";
import { sendTelegramMessage } from "./patrimonio/telegram";
import { getAudioFormatFromMimeType, transcribeAudio } from "./telegramAudio";

interface TelegramFile {
  file_id: string;
  mime_type?: string;
}

interface TelegramMessage {
  from?: { id: number };
  chat: { id: number; type: string };
  text?: string;
  voice?: TelegramFile;
  audio?: TelegramFile;
}

interface TelegramUpdate {
  message?: TelegramMessage;
}

export const telegramWebhook = httpAction(async (ctx, request) => {
  const expected = process.env.TELEGRAM_WEBHOOK_SECRET;
  const received = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
  if (!expected || received !== expected)
    return new Response("Não autorizado", { status: 401 });

  try {
    const { message } = (await request.json()) as TelegramUpdate;
    if (message && isOwnPrivateChat(message))
      await reply(ctx, message, String(message.from?.id));
  } catch {
    console.error("[Telegram Webhook] Falha ao processar a atualização");
  }
  return new Response("OK");
});

function isOwnPrivateChat({ chat, from }: TelegramMessage): boolean {
  return chat.type === "private" && from !== undefined && chat.id === from.id;
}

async function reply(
  ctx: ActionCtx,
  message: TelegramMessage,
  telegramId: string,
): Promise<void> {
  const chatId = message.chat.id;
  const user = await ctx.runQuery(
    internal.telegramHelpers.findUserByTelegramIdInternal,
    { telegramId },
  );
  if (!user) {
    await sendTelegramMessage(
      chatId,
      "⛔ Este Telegram não está vinculado a uma conta do Tucano.",
    );
    return;
  }

  let text = message.text;
  const audio = message.voice ?? message.audio;
  if (audio) {
    try {
      text = await transcribeAudio(
        await downloadTelegramFile(audio.file_id),
        getAudioFormatFromMimeType(audio.mime_type ?? ""),
      );
    } catch {
      console.error("[Telegram Webhook] Falha ao transcrever o áudio");
      await sendTelegramMessage(
        chatId,
        "⚠️ Erro ao transcrever áudio. Tente novamente ou envie uma mensagem de texto.",
      );
      return;
    }
  }
  if (!text) return;

  await sendTelegramMessage(chatId, await answerMessage(ctx, user._id, text));
}

async function downloadTelegramFile(fileId: string): Promise<ArrayBuffer> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const infoResponse = await fetch(
    `https://api.telegram.org/bot${token}/getFile?file_id=${encodeURIComponent(fileId)}`,
  );
  if (!infoResponse.ok) throw new Error("File info unavailable");
  const info = (await infoResponse.json()) as {
    ok: boolean;
    result?: { file_path?: string };
  };
  if (!info.ok || !info.result?.file_path)
    throw new Error("File path not found");

  const fileResponse = await fetch(
    `https://api.telegram.org/file/bot${token}/${info.result.file_path}`,
  );
  if (!fileResponse.ok) throw new Error("File download failed");
  return await fileResponse.arrayBuffer();
}
