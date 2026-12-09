import { defineConfig } from "vitest/config";

export default defineConfig({
  oxc: { jsx: { runtime: "automatic", importSource: "satori/jsx" } },
  test: { environment: "node", include: ["test/**/*.test.ts"], testTimeout: 20_000 },
});
