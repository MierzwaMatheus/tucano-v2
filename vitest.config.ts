import { defineConfig } from "vitest/config";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    environment: "edge-runtime",
    // O dist do SDK usa imports sem extensão: o Vite resolve, o Node puro não.
    server: { deps: { inline: ["@gatekey/react"] } },
    include: ["tests/convex/**/*.test.ts", "tests/hooks/**/*.test.ts", "tests/components/**/*.test.tsx"],
  },
});
