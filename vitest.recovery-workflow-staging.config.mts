import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const stagingSmokeId = process.env.ASTON_STAGING_SMOKE_ID ?? "";
const stagingSmokePhase = process.env.ASTON_STAGING_SMOKE_PHASE ?? "write";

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
