import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// The Worker and RecoveryWorkflow run locally in workerd. Only the explicitly
// remote=true RECOVERY_JOURNAL_DB binding in this isolated Wrangler config
// connects to Cloudflare. No Worker is deployed by this test harness.
export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      wrangler: {
        configPath: "./wrangler.recovery-staging.toml",
      },
      miniflare: {
        bindings: {
          ASTON_STAGING_SMOKE_ID: process.env.ASTON_STAGING_SMOKE_ID ?? "",
          ASTON_STAGING_SMOKE_PHASE: process.env.ASTON_STAGING_SMOKE_PHASE ?? "write",
          ASTON_RESILIENCE_PREFIX: process.env.ASTON_RESILIENCE_PREFIX ?? "",
          ASTON_RESILIENCE_PHASE: process.env.ASTON_RESILIENCE_PHASE ?? "",
        },
        workflows: {
          RECOVERY_WORKFLOW: {
            name: "aston-recovery-workflow",
            className: "RecoveryWorkflow",
          },
        },
      },
    })),
  ],
  test: {
    include: ["tests/recovery-workflow-staging/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
