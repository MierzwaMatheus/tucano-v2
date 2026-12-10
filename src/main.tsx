import { createRoot } from "react-dom/client";
import { useConvexAuthFromGateKey } from "@gatekey/convex";
import { createSessionStorageRefreshStore, GateKeyProvider } from "@gatekey/react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { RouterProvider } from "react-router-dom";
import "./index.css";
import { AccountGate } from "./AccountGate";
import { gatekeyFront } from "./lib/gatekey";
import { router } from "./router";

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL);
// Sessão por aba: recarregar a página não pede login de novo; fechar a aba encerra.
const refreshStorage = createSessionStorageRefreshStore("tucano:rt");

createRoot(document.getElementById("root")!).render(
  <GateKeyProvider
    issuer={gatekeyFront.issuer}
    clientId={gatekeyFront.clientId}
    redirectUri={`${window.location.origin}/callback`}
    postLogoutRedirectUri={`${window.location.origin}/`}
    scopes={["openid", "profile", "email", "offline_access"]}
    refreshStorage={refreshStorage}
  >
    <ConvexProviderWithAuth client={convex} useAuth={useConvexAuthFromGateKey}>
      <AccountGate>
        <RouterProvider router={router} />
      </AccountGate>
    </ConvexProviderWithAuth>
  </GateKeyProvider>,
);
