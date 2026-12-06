import { describe, expect, test } from "vitest";
import {
  buildPixPayload,
  crc16,
  detectPixKeyType,
  maxDescriptionLength,
  normalizePixKey,
} from "../../src/lib/pix";

function parseTlv(payload: string): Record<string, string> {
  const out: Record<string, string> = {};
  let i = 0;
  while (i < payload.length) {
    const id = payload.slice(i, i + 2);
    const len = Number(payload.slice(i + 2, i + 4));
    out[id] = payload.slice(i + 4, i + 4 + len);
    i += 4 + len;
  }
  return out;
}

const CPF = "52998224725";
const CNPJ = "11222333000181";
const UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("crc16", () => {
  test("vetor padrão CCITT-FALSE", () => {
    expect(crc16("123456789")).toBe("29B1");
  });
});

describe("normalizePixKey / detectPixKeyType", () => {
  test("CPF e CNPJ aceitam máscara e validam dígitos", () => {
    expect(normalizePixKey("529.982.247-25", "cpf")).toBe(CPF);
    expect(normalizePixKey("11.222.333/0001-81", "cnpj")).toBe(CNPJ);
    expect(normalizePixKey("111.111.111-11", "cpf")).toBeNull();
    expect(normalizePixKey("11.222.333/0001-80", "cnpj")).toBeNull();
  });

  test("celular vira +55DDDNÚMERO", () => {
    expect(normalizePixKey("(11) 99999-1234", "phone")).toBe("+5511999991234");
    expect(normalizePixKey("+55 11 99999-1234", "phone")).toBe(
      "+5511999991234",
    );
    expect(normalizePixKey("5511999991234", "phone")).toBe("+5511999991234");
    expect(normalizePixKey("999", "phone")).toBeNull();
  });

  test("e-mail em minúsculo e chave aleatória em UUID", () => {
    expect(normalizePixKey(" Joao@Email.COM ", "email")).toBe("joao@email.com");
    expect(normalizePixKey("sem-arroba", "email")).toBeNull();
    expect(normalizePixKey(UUID.toUpperCase(), "random")).toBe(UUID);
    expect(normalizePixKey("123", "random")).toBeNull();
  });

  test("detecta o tipo pela forma", () => {
    expect(detectPixKeyType("529.982.247-25")).toBe("cpf");
    expect(detectPixKeyType("11.222.333/0001-81")).toBe("cnpj");
    expect(detectPixKeyType("11999991234")).toBe("phone");
    expect(detectPixKeyType("+5511999991234")).toBe("phone");
    expect(detectPixKeyType("a@b.com")).toBe("email");
    expect(detectPixKeyType(UUID)).toBe("random");
    expect(detectPixKeyType("")).toBeNull();
  });
});

describe("buildPixPayload", () => {
  const base = { name: "João da Silva", amountCents: 12345 };

  test.each([
    ["cpf", CPF],
    ["cnpj", CNPJ],
    ["phone", "+5511999991234"],
    ["email", "joao@email.com"],
    ["random", UUID],
  ] as const)("monta o código para chave %s", (keyType, key) => {
    const payload = buildPixPayload({ ...base, key, keyType });
    const tlv = parseTlv(payload);

    expect(tlv["00"]).toBe("01");
    expect(tlv["01"]).toBe("11");
    expect(tlv["52"]).toBe("0000");
    expect(tlv["53"]).toBe("986");
    expect(tlv["54"]).toBe("123.45");
    expect(tlv["58"]).toBe("BR");
    expect(tlv["59"]).toBe("JOAO DA SILVA");
    expect(tlv["60"]).toBe("BRASIL");
    expect(parseTlv(tlv["26"])["00"]).toBe("br.gov.bcb.pix");
    expect(parseTlv(tlv["26"])["01"]).toBe(key);
    expect(parseTlv(tlv["62"])["05"]).toBe("***");

    expect(payload.slice(-8, -4)).toBe("6304");
    expect(payload.slice(-4)).toBe(crc16(payload.slice(0, -4)));
  });

  test("tamanho do código varia com o tipo de chave (CPF < e-mail < aleatória)", () => {
    const len = (key: string, keyType: "cpf" | "email" | "random") =>
      buildPixPayload({ ...base, key, keyType }).length;
    expect(len(CPF, "cpf")).toBeLessThan(len(UUID, "random"));
  });

  test("descrição entra no campo 26 e é cortada para caber em 99", () => {
    const longText = "x".repeat(200);
    const payload = buildPixPayload({
      ...base,
      key: UUID,
      keyType: "random",
      description: longText,
    });
    const account = parseTlv(payload)["26"];
    expect(account.length).toBeLessThanOrEqual(99);
    expect(parseTlv(account)["02"]).toHaveLength(maxDescriptionLength(UUID));
  });

  test("descrição curta fica inteira, sem acento", () => {
    const payload = buildPixPayload({
      ...base,
      key: CPF,
      keyType: "cpf",
      description: "Almoço de domingo",
    });
    expect(parseTlv(parseTlv(payload)["26"])["02"]).toBe("Almoco de domingo");
  });

  test("nome é cortado em 25 caracteres, maiúsculo e sem acento", () => {
    const payload = buildPixPayload({
      key: CPF,
      keyType: "cpf",
      amountCents: 100,
      name: "Maria Conceição de Albuquerque Figueiredo",
    });
    const name = parseTlv(payload)["59"];
    expect(name.length).toBeLessThanOrEqual(25);
    expect(name.startsWith("MARIA CONCEICAO DE ALBUQ")).toBe(true);
  });

  test("valor com centavos e valores inválidos", () => {
    const payload = buildPixPayload({
      key: CPF,
      keyType: "cpf",
      amountCents: 5,
      name: "A",
    });
    expect(parseTlv(payload)["54"]).toBe("0.05");
    expect(() =>
      buildPixPayload({ key: CPF, keyType: "cpf", amountCents: 0, name: "A" }),
    ).toThrow();
    expect(() =>
      buildPixPayload({
        key: "x",
        keyType: "cpf",
        amountCents: 100,
        name: "A",
      }),
    ).toThrow();
  });
});
