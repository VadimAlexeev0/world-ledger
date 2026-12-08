import { defineConfig } from "vitest/config";

// Each test file starts its own local D1 (workerd, through Miniflare) in a hook; with many files
// starting at once on a few cores, a start alone can take longer than a hook's default 10 seconds.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
