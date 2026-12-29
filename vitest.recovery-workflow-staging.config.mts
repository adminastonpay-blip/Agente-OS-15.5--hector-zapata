import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Capture each invocation's values in the Node/Vite config process. Vite's
// define replacement carries these immutable scalar values into the Worker
// test bundle; this avoids relying on custom Miniflare bindings being visible
// through cloudflare:test's env object.
const stagingSmokeId = process.env.ASTON_STAGING_SMOKE_ID ?? "";
const stagingSmokePhase = process.env.ASTON_STAGING_SMOKE_PHASE ?? "write";
const resiliencePrefix = process.env.ASTON_RESILIENCE_PREFIX ?? "";
const resiliencePhase = process.env.ASTON_RESILIENCE_PHASE ?? "";

export default defineConfig({
  define: {
    __ASTON_RESILIENCE_PREFIX__: JSON.stringify(resiliencePrefix),
    __ASTON_RESILIENCE_PHASE__: JSON.stringify(resiliencePhase),
  },
  plugins: [
    cloudflareTest({
      wrangler: {
        configPath: "./wrangler.recovery-staging.toml",
      },
      miniflare: {
        bindings: {
          ASTON_STAGING_SMOKE_ID: stagingSmokeId,
          ASTON_STAGING_SMOKE_PHASE: stagingSmokePhase,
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
