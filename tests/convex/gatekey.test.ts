// @ts-nocheck
/// <reference types="vite/client" />
// Login pelo GateKey: a conta do GateKey se liga à conta do Tucano pelo e-mail, as
// permissões (tucano:read e tucano:write) valem em cada função, o perfil (nome e foto)
// vem do GateKey e o login antigo não entra mais.
import { convexTest } from "convex-test";
import { describe, expect, test } from "vitest";
import schema from "../../convex/schema";
import { api } from "../../convex/_generated/api";
import { gkIdentity } from "./gatekeyFake";

const modules = import.meta.glob("../../convex/**/*.ts");

async function oldUser(t, email: string) {
  return t.run(async (ctx) => {
    const userId = await ctx.db.insert("users", { email, name: "Nome antigo" });
    await ctx.db.insert("categories", {
      userId,
      name: "Mercado",
      type: "expense",
      isActive: true,
      createdAt: Date.now(),
    });
    return userId;
  });
}

describe("login pelo GateKey", () => {
  test("liga a conta do GateKey à conta antiga pelo e-mail e mostra os dados dela", async () => {
    const t = convexTest(schema, modules);
    const userId = await oldUser(t, "ana@teste.dev");
    const ana = gkIdentity(t, "gk_ana", "Ana@Teste.dev");
    expect(await ana.mutation(api.account.ensure, {})).toBe(userId);
    expect(await ana.mutation(api.account.ensure, {})).toBe(userId);
    const cats = await ana.query(api.categories.list, {});
    expect(cats.map((c) => c.name)).toEqual(["Mercado"]);
  });

  test("e-mail novo ganha conta nova e vazia", async () => {
    const t = convexTest(schema, modules);
    await oldUser(t, "ana@teste.dev");
    const bia = gkIdentity(t, "gk_bia", "bia@teste.dev");
    const userId = await bia.mutation(api.account.ensure, {});
    expect(await bia.query(api.categories.list, {})).toEqual([]);
    expect((await t.run((ctx) => ctx.db.get(userId))).email).toBe("bia@teste.dev");
  });

  test("sem permissão de gravar, não cria; sem permissão de ver, não lista", async () => {
    const t = convexTest(schema, modules);
    await oldUser(t, "leitor@teste.dev");
    const leitor = gkIdentity(t, "gk_leitor", "leitor@teste.dev", ["tucano:read"]);
    await leitor.mutation(api.account.ensure, {});
    await expect(
      leitor.mutation(api.categories.create, { name: "Lazer", type: "expense" }),
    ).rejects.toThrow(/permissão/);
    expect(await leitor.query(api.categories.list, {})).toHaveLength(1);

    const sem = gkIdentity(t, "gk_leitor", "leitor@teste.dev", []);
    await expect(sem.query(api.categories.list, {})).rejects.toThrow(/permissão/);
  });

  test("nome e foto vêm do perfil do GateKey", async () => {
    const t = convexTest(schema, modules);
    const userId = await oldUser(t, "ana@teste.dev");
    const ana = gkIdentity(t, "gk_ana", "ana@teste.dev", undefined, {
      name: "Ana Souza",
      picture: "https://auth.mmlo.app/foto.png",
    });
    await ana.mutation(api.account.ensure, {});
    const me = await ana.query(api.users.getCurrentUser, {});
    expect(me).toMatchObject({ name: "Ana Souza", photoUrl: "https://auth.mmlo.app/foto.png" });
    // Guardado também, para o Telegram e o agente.
    expect(await t.run((ctx) => ctx.db.get(userId))).toMatchObject({ name: "Ana Souza" });
  });

  test("o login antigo não vale mais: só o GateKey entra", async () => {
    const t = convexTest(schema, modules);
    const userId = await oldUser(t, "velho@teste.dev");
    const velho = t.withIdentity({ subject: `${userId}|sessao` });
    expect(await velho.query(api.categories.list, {})).toEqual([]);
    expect(await velho.query(api.users.getCurrentUser, {})).toBeNull();
    await expect(velho.mutation(api.account.ensure, {})).rejects.toThrow(/autenticado/);
    await expect(
      velho.mutation(api.categories.create, { name: "X", type: "expense" }),
    ).rejects.toThrow();
  });
});
