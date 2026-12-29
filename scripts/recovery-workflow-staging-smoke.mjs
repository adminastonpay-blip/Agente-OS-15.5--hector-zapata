#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const required = [
  "CLOUDFLARE_API_TOKEN",
  "CLOUDFLARE_ACCOUNT_ID",
  "STAGING_D1_DATABASE_ID",
];
for (const key of required) {
  if (!process.env[key]) {
    console.error(`BLOCKED: required environment variable ${key} is missing`);
    process.exit(2);
  }
}
if (process.env.ALLOW_REMOTE_STAGING_SMOKE !== "1") {
  console.error("BLOCKED: set ALLOW_REMOTE_STAGING_SMOKE=1 only after explicit staging authorization");
  process.exit(2);
}
if (process.env.STAGING_D1_DATABASE_ID === "<STAGING_D1_DATABASE_ID>") {
  console.error("BLOCKED: replace the staging D1 placeholder with the dedicated database ID");
  process.exit(2);
}

const configPath = "wrangler.recovery-staging.toml";
const toml = await readFile(configPath, "utf8");
if (!toml.includes(`database_id = "${process.env.STAGING_D1_DATABASE_ID}"`)) {
  console.error("BLOCKED: STAGING_D1_DATABASE_ID does not match wrangler.recovery-staging.toml");
  process.exit(2);
}
if (!toml.includes('binding = "RECOVERY_JOURNAL_DB"') || !toml.includes('remote = true')) {
  console.error("BLOCKED: staging config must expose only the dedicated remote D1 binding");
  process.exit(2);
}

function run(command, args) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: process.env,
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function runCapture(command, args) {
  const result = spawnSync(command, args, {
    encoding: "utf8",
    env: process.env,
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? "");
    process.exit(result.status ?? 1);
  }
  process.stdout.write(result.stdout ?? "");
  return `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
}

// Read-only preflight. No migration or deployment command is present here.
const schema = runCapture("npx", [
  "wrangler", "d1", "execute", "aston-recovery-journal-staging",
  "--remote", "--config", configPath,
  "--command",
  "SELECT name FROM sqlite_master WHERE type IN ('table','index') AND name IN ('recovery_workflow_journal','idx_recovery_workflow_journal_tenant_created') ORDER BY name;",
]);
for (const expected of ["recovery_workflow_journal", "idx_recovery_workflow_journal_tenant_created"]) {
  if (!schema.includes(expected)) {
    console.error(`BLOCKED: staging D1 schema is missing ${expected}; migration is not applied`);
    process.exit(3);
  }
}

process.env.ASTON_STAGING_SMOKE_ID = `aston-staging-${randomUUID()}`;

// Separate Vitest invocations create fresh workerd runtimes. The first executes
// the real RecoveryWorkflow; the second recovers and verifies its D1 journal.
process.env.ASTON_STAGING_SMOKE_PHASE = "write";
run("npx", ["vitest", "run", "--config", "vitest.recovery-workflow-staging.config.mts"]);
process.env.ASTON_STAGING_SMOKE_PHASE = "verify";
run("npx", ["vitest", "run", "--config", "vitest.recovery-workflow-staging.config.mts"]);

console.log(`PASS: RecoveryWorkflow staging journal recovered across fresh runtimes (${process.env.ASTON_STAGING_SMOKE_ID}).`);
