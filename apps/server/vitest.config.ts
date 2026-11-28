import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./test/global-setup.ts"],
    env: { NODE_ENV: "test" },
    // All test files share one event queue, so they must not run at the same time.
    fileParallelism: false,
  },
});
