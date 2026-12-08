import { defineConfig } from "vitest/config";

// Each test file seeds its own local D1; run side by side, a view's load can take a few seconds.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
