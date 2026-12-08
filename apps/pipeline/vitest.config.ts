import { defineConfig } from "vitest/config";

export default defineConfig({
  // The reader tests run whole sessions against a local D1; on a busy machine they pass 5 seconds,
  // and starting the D1 in a hook can pass a hook's default 10.
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
