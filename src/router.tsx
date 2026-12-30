import { createBrowserRouter, Navigate } from "react-router-dom";
import App from "./App";
import { FinancePage } from "./pages/FinancePage";
import { ShoppingPage } from "./pages/ShoppingPage";
import { CardsPage } from "./pages/CardsPage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { ContactsPage } from "./pages/ContactsPage";
import { PatrimonioPage } from "./pages/PatrimonioPage";
import { SettingsPage } from "./pages/SettingsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { McpConsentPage } from "./pages/McpConsentPage";
import { WidgetConnectPage } from "./pages/WidgetConnectPage";
import { ConnectAiPage } from "./pages/ConnectAiPage";
import { CallbackPage } from "./pages/CallbackPage";
import { EnvelopePage } from "./pages/EnvelopePage";
import { EnvelopeTypesPage } from "./pages/EnvelopeTypesPage";
import { RecurringPage } from "./pages/RecurringPage";

export const router = createBrowserRouter([
  {
    path: "/callback",
    element: <CallbackPage />,
  },
  {
    path: "/mcp/consent",
    element: <McpConsentPage />,
  },
  {
    path: "/widget",
    element: <WidgetConnectPage />,
  },
  {
    path: "/",
    element: <App />,
    children: [
      {
        index: true,
        element: <Navigate to="/finance" replace />,
      },
      {
        path: "finance",
        element: <FinancePage />,
      },
      {
        path: "shopping",
        element: <ShoppingPage />,
      },
      {
        path: "cards",
        element: <CardsPage />,
      },
      {
        path: "dashboard",
        element: <DashboardPage />,
      },
      {
        path: "recurring",
        element: <RecurringPage />,
      },
      {
        path: "envelopes/:envelopeId",
        element: <EnvelopePage />,
      },
      {
        path: "envelope-types",
        element: <EnvelopeTypesPage />,
      },
      {
        path: "categories",
        element: <CategoriesPage />,
      },
      {
        path: "contacts",
        element: <ContactsPage />,
      },
      {
        path: "patrimonio",
        element: <PatrimonioPage />,
      },
      {
        path: "settings",
        element: <SettingsPage />,
      },
      {
        path: "connect",
        element: <ConnectAiPage />,
      },
    ],
  },
]);
