import { gateKeyAuthProvider } from "@gatekey/convex/server";
import { gatekeyConfig } from "./lib/gatekey";

// GateKey é o único login do Tucano. O login antigo (Convex Auth) não é mais aceito.
const { issuer, clientId, jwksUrl } = gatekeyConfig();

export default {
  providers: [gateKeyAuthProvider({ issuer, clientId, jwksUrl })],
};
