import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Deliberately do not load wrangler.toml: it contains production DB and other
// bindings. This harness exposes only the real Worker entrypoint, local D1,
// and the local Recovery Workflow binding.
export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/index.ts",
      remoteBindings: false,
      miniflare: {
        compatibilityDate: "2026-12-28",
        compatibilityFlags: ["nodejs_compat"],
        d1Databases: {
          RECOVERY_JOURNAL_DB: "aston-recovery-workflow-vitest-local",
        },
        workflows: {
          RECOVERY_WORKFLOW: {
            name: "aston-recovery-workflow",
            className: "RecoveryWorkflow",
          },
        },
      },
    }),
  ],
  test: {
    include: ["tests/recovery-workflow-vitest/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
