import { gateKeyAuthProvider } from "@gatekey/convex/server";
import { GATEKEY_CLIENT_ID, GATEKEY_ISSUER } from "./lib/gatekey";

// GateKey é o único login do Tucano. O login antigo (Convex Auth) não é mais aceito.
export default {
  providers: [
    gateKeyAuthProvider({
      issuer: GATEKEY_ISSUER,
      clientId: GATEKEY_CLIENT_ID,
    }),
  ],
};
