import path from "node:path";
import { defineConfig } from "vitest/config";

// Projects are discovered by glob: a test file added under tests/unit, tests/build,
// tests/model or tests/db runs with no further configuration. Run one with `--project` (root package.json).
export default defineConfig({
  root: import.meta.dirname,
  resolve: { alias: { "@web": path.resolve(import.meta.dirname, "../apps/web") } },
  test: {
    // A stray `.only` must fail the run instead of silently skipping every other test.
    allowOnly: false,
    projects: [
      {
        extends: true,
        test: { name: "unit", include: ["unit/**/*.test.ts"], environment: "node" },
      },
      {
        // Assertions over the output of `pnpm build`.
        extends: true,
        test: { name: "build", include: ["build/**/*.test.ts"], environment: "node" },
      },
      {
        // The embedding model itself (spec 14). Needs its files: `pnpm model`.
        extends: true,
        test: {
          name: "model",
          include: ["model/**/*.test.ts"],
          environment: "node",
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: ["db/**/*.test.ts"],
          globalSetup: [path.join(import.meta.dirname, "db/support/global-setup.ts")],
          // The suites share one database.
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
