// Conferência no GateKey feita pelo servidor do Tucano (o agente do MCP não traz o
// token do GateKey): pede um token com a credencial de servidor do app e lê o acesso atual
// da pessoa (permissões e suspensão) na API de gestão.
import { gatekeyConfig } from "./gatekey";

export type Permission = "tucano:read" | "tucano:write";

export const NEEDS: Record<Permission, string> = {
  "tucano:read": "ver lançamentos, cartões, contatos e listas",
  "tucano:write": "lançar, editar e apagar",
};

let cached: { token: string; until: number } | null = null;

async function serverToken(): Promise<string> {
  if (cached && cached.until > Date.now()) return cached.token;
  const secret = process.env.GATEKEY_SERVER_SECRET;
  if (!secret) throw new Error("GATEKEY_SERVER_SECRET não configurado no Tucano.");
  const { clientId, serverBase } = gatekeyConfig();
  const res = await fetch(`${serverBase}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: clientId,
      client_secret: secret,
      scope: "grants:read",
    }).toString(),
  });
  if (!res.ok) throw new Error(`GateKey recusou a credencial de servidor (${res.status}).`);
  const body = (await res.json()) as { access_token: string; expires_in?: number };
  cached = {
    token: body.access_token,
    until: Date.now() + Math.max(0, (body.expires_in ?? 60) - 30) * 1000,
  };
  return body.access_token;
}

type GrantsResponse = {
  data: { suspended?: boolean; grants: { permissions: string[] }[] }[];
};

/** Mensagem de recusa, ou null se a conta do GateKey (`sub`) tem a permissão agora. */
export async function gateKeyDenial(sub: string, need: Permission): Promise<string | null> {
  const res = await fetch(
    `${gatekeyConfig().serverBase}/api/v1/grants?userId=${encodeURIComponent(sub)}`,
    { headers: { Authorization: `Bearer ${await serverToken()}` } },
  );
  if (res.status === 401) cached = null;
  if (!res.ok) throw new Error(`Não foi possível conferir o acesso no GateKey (${res.status}).`);
  const row = ((await res.json()) as GrantsResponse).data[0];
  if (!row) return "Você não tem mais acesso ao Tucano no GateKey.";
  if (row.suspended) return "Seu acesso ao Tucano está suspenso no GateKey.";
  if (!row.grants.some((g) => g.permissions.includes(need))) {
    return `Você não tem permissão para ${NEEDS[need]} no Tucano.`;
  }
  return null;
}
