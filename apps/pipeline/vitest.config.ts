import { defineConfig } from "vitest/config";

export default defineConfig({
  // The reader tests run whole sessions against a local D1; on a busy machine they pass 5 seconds.
  test: { include: ["test/**/*.test.ts"], testTimeout: 20_000 },
});
