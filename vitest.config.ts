import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/*/src/**/*.test.ts",
      "packages/*/src/**/*.test.tsx",
      "packages/*/src/**/*.spec.ts",
    ],
    environment: "node",
    setupFiles: ["packages/frontend/src/__tests__/browser-api.setup.ts"],
    reporters: "default",
  },
});
