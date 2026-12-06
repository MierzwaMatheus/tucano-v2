export type PixKeyType = "cpf" | "cnpj" | "phone" | "email" | "random";

export const PIX_KEY_TYPES: PixKeyType[] = [
  "cpf",
  "cnpj",
  "phone",
  "email",
  "random",
];

export const PIX_KEY_LABELS: Record<PixKeyType, string> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  phone: "Celular",
  email: "E-mail",
  random: "Chave aleatória",
};

const PIX_GUI = "br.gov.bcb.pix";
const MERCHANT_ACCOUNT_MAX = 99;
const NAME_MAX = 25;
const CITY = "BRASIL";
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

export function isValidCpf(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (const size of [9, 10]) {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(d[i]) * (size + 1 - i);
    const check = ((sum * 10) % 11) % 10;
    if (check !== Number(d[size])) return false;
  }
  return true;
}

export function isValidCnpj(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  for (const size of [12, 13]) {
    const weights =
      size === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Number(d[i]) * weights[i];
    const rest = sum % 11;
    const check = rest < 2 ? 0 : 11 - rest;
    if (check !== Number(d[size])) return false;
  }
  return true;
}

/** Sugere o tipo pela forma da chave. 11 dígitos: CPF válido ou celular. */
export function detectPixKeyType(raw: string): PixKeyType | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.includes("@")) return "email";
  if (UUID_REGEX.test(value.toLowerCase())) return "random";
  if (value.startsWith("+")) return "phone";
  const d = onlyDigits(value);
  if (d.length === 14 && isValidCnpj(d)) return "cnpj";
  if (d.length === 11 && isValidCpf(d)) return "cpf";
  if (d.length === 11 || d.length === 10) return "phone";
  if ((d.length === 12 || d.length === 13) && d.startsWith("55"))
    return "phone";
  return null;
}

/** Devolve a chave no formato aceito pelo Pix ou null se for inválida. */
export function normalizePixKey(raw: string, type: PixKeyType): string | null {
  const value = raw.trim();
  switch (type) {
    case "cpf": {
      const d = onlyDigits(value);
      return isValidCpf(d) ? d : null;
    }
    case "cnpj": {
      const d = onlyDigits(value);
      return isValidCnpj(d) ? d : null;
    }
    case "phone": {
      let d = onlyDigits(value);
      if ((d.length === 12 || d.length === 13) && d.startsWith("55")) {
        d = d.slice(2);
      }
      if (d.length !== 10 && d.length !== 11) return null;
      return `+55${d}`;
    }
    case "email": {
      const email = value.toLowerCase();
      return EMAIL_REGEX.test(email) && email.length <= 77 ? email : null;
    }
    case "random": {
      const uuid = value.toLowerCase();
      return UUID_REGEX.test(uuid) ? uuid : null;
    }
  }
}

export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

function field(id: string, value: string): string {
  return `${id}${value.length.toString().padStart(2, "0")}${value}`;
}

export function sanitizePixName(name: string): string {
  return stripAccents(name)
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX)
    .trim();
}

export function sanitizePixDescription(description: string): string {
  return stripAccents(description)
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Quantos caracteres de descrição cabem junto com a chave (limite de 99 do campo 26). */
export function maxDescriptionLength(key: string): number {
  const used =
    field("00", PIX_GUI).length + field("01", key).length + "0200".length;
  return Math.max(0, MERCHANT_ACCOUNT_MAX - used);
}

export interface PixPayloadInput {
  key: string;
  keyType: PixKeyType;
  name: string;
  amountCents: number;
  description?: string;
}

export function buildPixPayload(input: PixPayloadInput): string {
  const key = normalizePixKey(input.key, input.keyType);
  if (!key) throw new Error("Chave Pix inválida");
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0)
    throw new Error("Valor inválido");
  if (input.amountCents > 99_999_999_999)
    throw new Error("Valor acima do limite do Pix");

  const name = sanitizePixName(input.name) || "RECEBEDOR";
  const description = sanitizePixDescription(input.description ?? "").slice(
    0,
    maxDescriptionLength(key),
  );

  const account =
    field("00", PIX_GUI) +
    field("01", key) +
    (description ? field("02", description) : "");

  const amount = (input.amountCents / 100).toFixed(2);

  const body =
    field("00", "01") +
    field("01", "11") +
    field("26", account) +
    field("52", "0000") +
    field("53", "986") +
    field("54", amount) +
    field("58", "BR") +
    field("59", name) +
    field("60", CITY) +
    field("62", field("05", "***")) +
    "6304";

  return body + crc16(body);
}
