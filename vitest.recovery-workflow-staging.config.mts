import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Capture the per-invocation values while Vite loads this config. The parent
// staging runner supplies these through spawnSync({ env }); keeping the
// capture outside cloudflareTest's async callback avoids reading process.env
// later, after the plugin has initialized its Worker runtime.
const stagingSmokeId = process.env.ASTON_STAGING_SMOKE_ID ?? "";
const stagingSmokePhase = process.env.ASTON_STAGING_SMOKE_PHASE ?? "write";
const resiliencePrefix = process.env.ASTON_RESILIENCE_PREFIX ?? "";
const resiliencePhase = process.env.ASTON_RESILIENCE_PHASE ?? "";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./wrangler.recovery-staging.toml",
      },
      miniflare: {
        bindings: {
          ASTON_STAGING_SMOKE_ID: stagingSmokeId,
          ASTON_STAGING_SMOKE_PHASE: stagingSmokePhase,
          ASTON_RESILIENCE_PREFIX: resiliencePrefix,
          ASTON_RESILIENCE_PHASE: resiliencePhase,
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
    include: ["tests/recovery-workflow-staging/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
