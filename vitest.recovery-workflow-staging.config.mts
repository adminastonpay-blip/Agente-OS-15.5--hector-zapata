import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Uses only the dedicated RECOVERY_JOURNAL_DB binding from this isolated
// config. remoteBindings is deliberate and must only be used after the
// staging database ID and credentials have been explicitly provisioned.
export default defineConfig({
  plugins: [
    cloudflareTest({
      configPath: "./wrangler.recovery-staging.toml",
      remoteBindings: true,
    }),
  ],
  test: {
    include: ["tests/recovery-workflow-staging/**/*.test.ts"],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    pool: "forks",
    fileParallelism: false,
  },
});
