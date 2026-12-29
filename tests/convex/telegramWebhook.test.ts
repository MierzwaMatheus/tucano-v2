// @ts-nocheck
/// <reference types="vite/client" />
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { installFakeGateKey } from "./gatekeyFake";
import { financeSetup } from "./financeFake";

const modules = import.meta.glob("../../convex/**/*.ts");
const SECRET = "segredo-do-cabecalho";
let sent;
let logs;
let ai;
let openAiStatus;

beforeEach(() => {
  installFakeGateKey();
  vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", SECRET);
  vi.stubEnv("TELEGRAM_SECRET", "42");
  sent = [];
  logs = [];
  ai = { action: "transaction_add", params: { type: "expense", amountCents: 5000, name: "Café" } };
  openAiStatus = 200;
  for (const level of ["log", "error", "warn"])
    vi.spyOn(console, level).mockImplementation((...args) => logs.push(args.map(String).join(" ")));
  vi.stubGlobal("fetch", async (input, init) => {
    const url = String(input);
    if (url.includes("/sendMessage")) {
      sent.push(JSON.parse(init.body));
      return Response.json({ ok: true });
    }
    if (url.includes("/getFile")) return Response.json({ ok: true, result: { file_path: "voice/a.oga" } });
    if (url.includes("/file/bot")) return new Response(new Uint8Array([1, 2]));
    if (url.includes("api.openai.com"))
      return openAiStatus === 200
        ? Response.json({ text: "frase secreta falada" })
        : new Response("detalhe interno da openai", { status: openAiStatus });
    if (url.includes("openrouter.ai"))
      return typeof ai === "number"
        ? new Response("detalhe interno do openrouter", { status: ai })
        : Response.json({ choices: [{ message: { content: typeof ai === "string" ? ai : JSON.stringify(ai) } }] });
    throw new Error(`fetch inesperado: ${url}`);
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const message = (extra = {}) => ({ from: { id: 42 }, chat: { id: 42, type: "private" }, text: "texto secreto", ...extra });
const post = (t, msg = message(), secret = SECRET) =>
  t.fetch("/telegram/webhook", {
    method: "POST",
    headers: secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {},
    body: JSON.stringify({ message: msg }),
  });

describe("webhook do Telegram", () => {
  test("as rotas abertas de IA e transcrição não existem mais", async () => {
    const { t } = await financeSetup(modules);
    for (const path of ["/aiAgent/processMessage", "/telegramAudio/transcribe"])
      expect((await t.fetch(path, { method: "POST", body: "{}" })).status).toBe(404);
  });

  test("sem segredo configurado, recusa sempre", async () => {
    const s = await financeSetup(modules);
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "");
    expect((await post(s.t, message(), "")).status).toBe(401);
    expect((await post(s.t, message(), "42")).status).toBe(401);
    expect(await s.all()).toHaveLength(0);
  });

  test("o ID antigo não vale mais como segredo", async () => {
    const s = await financeSetup(modules);
    expect((await post(s.t, message(), "42")).status).toBe(401);
  });

  test("pessoa vinculada lança e recebe a resposta", async () => {
    const s = await financeSetup(modules);
    expect((await post(s.t)).status).toBe(200);
    expect(await s.all()).toHaveLength(1);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ chat_id: 42 });
    expect(sent[0].text).toContain("R$ 50.00");
  });

  test("grupo ou chat de outra pessoa não recebe nada", async () => {
    const s = await financeSetup(modules);
    await post(s.t, message({ chat: { id: -100, type: "group" } }));
    await post(s.t, message({ chat: { id: 7, type: "private" } }));
    expect(sent).toHaveLength(0);
    expect(await s.all()).toHaveLength(0);
  });

  test("quem não está vinculado não chega à IA", async () => {
    const s = await financeSetup(modules);
    await post(s.t, message({ from: { id: 9 }, chat: { id: 9, type: "private" } }));
    expect(sent[0].text).toContain("não está vinculado");
    expect(await s.all()).toHaveLength(0);
  });

  test("áudio é transcrito sem o texto ir para o log", async () => {
    const s = await financeSetup(modules);
    await post(s.t, message({ text: undefined, voice: { file_id: "f", mime_type: "audio/ogg" } }));
    expect(await s.all()).toHaveLength(1);
    expect(logs.join("\n")).not.toContain("secret");
  });

  test("falhas externas viram mensagem simples, sem detalhe na resposta nem no log", async () => {
    const s = await financeSetup(modules);
    ai = 500;
    await post(s.t);
    ai = "{texto secreto quebrado}";
    await post(s.t);
    openAiStatus = 500;
    await post(s.t, message({ text: undefined, voice: { file_id: "f" } }));
    expect(sent).toHaveLength(3);
    const everything = JSON.stringify(sent) + logs.join("\n");
    expect(everything).not.toMatch(/detalhe interno|secreto/);
  });
});
