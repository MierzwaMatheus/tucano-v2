// Login do Tucano: tenant mmlo do GateKey, app "tucano" (o `aud` do token).
// Sem variáveis no Convex, vale a produção; um GateKey de desenvolvimento troca por:
//   GATEKEY_ISSUER       claim `iss` dos tokens
//   GATEKEY_CLIENT_ID    app no GateKey
//   GATEKEY_JWKS_URL     JWKS alcançável pelo Convex (padrão: <issuer>/jwks)
//   GATEKEY_SERVER_BASE  base de /token e /api/v1/grants (padrão: o issuer)
const PROD_ISSUER = "https://auth.mmlo.app/t/mmlo";
const PROD_CLIENT_ID = "tucano";

export function gatekeyConfig() {
  const issuer = process.env.GATEKEY_ISSUER ?? PROD_ISSUER;
  return {
    issuer,
    clientId: process.env.GATEKEY_CLIENT_ID ?? PROD_CLIENT_ID,
    jwksUrl: process.env.GATEKEY_JWKS_URL || undefined,
    serverBase: process.env.GATEKEY_SERVER_BASE ?? issuer,
  };
}
