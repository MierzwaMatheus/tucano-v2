import { createRoot } from "react-dom/client";
import { useConvexAuthFromGateKey } from "@gatekey/convex";
import { GateKeyAccessBoundary } from "@gatekey/convex/react";
import {
  createSessionStorageRefreshStore,
  GateKeyProvider,
} from "@gatekey/react";
import { ConvexProviderWithAuth, ConvexReactClient } from "convex/react";
import { RouterProvider } from "react-router-dom";
import "./index.css";
import { AccountGate } from "./AccountGate";
import { gatekeyFront } from "./lib/gatekey";
import { rememberReturnPath } from "./lib/session";
import { router } from "./router";

const convex = new ConvexReactClient(import.meta.env.VITE_CONVEX_URL);
// Refresh por aba (F5 não pede login). Aba nova: o SDK confere a sessão do GateKey sozinho (prompt=none).
const refreshStorage = createSessionStorageRefreshStore("tucano:rt");

createRoot(document.getElementById("root")!).render(
  <GateKeyProvider
    issuer={gatekeyFront.issuer}
    clientId={gatekeyFront.clientId}
    redirectUri={`${window.location.origin}/callback`}
    postLogoutRedirectUri={`${window.location.origin}/`}
    scopes={["openid", "profile", "email", "offline_access"]}
    refreshStorage={refreshStorage}
    silentSignIn={rememberReturnPath}
  >
    <ConvexProviderWithAuth client={convex} useAuth={useConvexAuthFromGateKey}>
      <GateKeyAccessBoundary>
        <AccountGate>
          <RouterProvider router={router} />
        </AccountGate>
      </GateKeyAccessBoundary>
    </ConvexProviderWithAuth>
  </GateKeyProvider>,
);
