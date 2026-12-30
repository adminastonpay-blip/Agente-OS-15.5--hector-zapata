import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Dedicated local workerd harness: no wrangler.toml, remote bindings, D1,
// AWS credentials, KMS keys, Lambda, or production resources are loaded.
export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./tests/ml-dsa65-auth-workerd/worker.ts",
      remoteBindings: false,
      miniflare: {
        compatibilityDate: "2026-12-28",
        compatibilityFlags: ["nodejs_compat"],
      },
    }),
  ],
  test: {
    include: ["tests/ml-dsa65-auth-workerd/**/*.test.ts"],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
