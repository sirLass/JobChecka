import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Mirror the web app's tsconfig path alias so lib code under test can
    // import "@/lib/..." the same way the Next app does.
    alias: { "@": fileURLToPath(new URL("./apps/web", import.meta.url)) },
  },
  test: {
    include: [
      "packages/*/src/**/*.test.ts",
      "apps/web/lib/**/*.test.ts",
      "apps/extension/src/**/*.test.ts",
    ],
    environment: "node",
  },
});
