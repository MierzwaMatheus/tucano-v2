import { createBrowserRouter, Navigate } from "react-router-dom";
import App from "./App";
import { FinancePage } from "./pages/FinancePage";
import { ShoppingPage } from "./pages/ShoppingPage";
import { CardsPage } from "./pages/CardsPage";
import { CategoriesPage } from "./pages/CategoriesPage";
import { ContactsPage } from "./pages/ContactsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { McpConsentPage } from "./pages/McpConsentPage";
import { ConnectAiPage } from "./pages/ConnectAiPage";

export const router = createBrowserRouter([
  {
    path: "/mcp/consent",
    element: <McpConsentPage />,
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
        path: "categories",
        element: <CategoriesPage />,
      },
      {
        path: "contacts",
        element: <ContactsPage />,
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
