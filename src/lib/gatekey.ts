// GateKey no navegador: produção por padrão; um GateKey de desenvolvimento entra por
// VITE_GATEKEY_ISSUER e VITE_GATEKEY_CLIENT_ID (veja .env.example).
type Env = { VITE_GATEKEY_ISSUER?: string; VITE_GATEKEY_CLIENT_ID?: string };

export function gatekeyFrontConfig(env: Env) {
  const issuer = env.VITE_GATEKEY_ISSUER || "https://auth.mmlo.app/t/mmlo";
  return {
    issuer,
    clientId: env.VITE_GATEKEY_CLIENT_ID || "tucano",
    accountUrl: `${new URL(issuer).origin}/conta`,
  };
}

export const gatekeyFront = gatekeyFrontConfig(import.meta.env);
