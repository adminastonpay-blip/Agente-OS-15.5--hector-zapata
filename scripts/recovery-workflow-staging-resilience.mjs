#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const required = ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "STAGING_D1_DATABASE_ID"];
for (const key of required) {
  if (!process.env[key]) throw new Error(`BLOCKED: required environment variable ${key} is missing`);
}
if (process.env.ALLOW_REMOTE_STAGING_SMOKE !== "1") {
  throw new Error("BLOCKED: explicit remote staging confirmation is required");
}
if (!/^[0-9a-f-]{36}$/i.test(process.env.STAGING_D1_DATABASE_ID)) {
  throw new Error("BLOCKED: STAGING_D1_DATABASE_ID must be a D1 UUID");
}

const configPath = "wrangler.recovery-staging.toml";
const databaseName = "aston-recovery-journal-staging";
const sentinelId = "aston-staging-cd4b2de7-53fc-48b8-b05a-473da2b61a3d";
const toml = await readFile(configPath, "utf8");
if (!toml.includes(`database_id = "${process.env.STAGING_D1_DATABASE_ID}"`) ||
    !toml.includes(`database_name = "${databaseName}"`) ||
    !toml.includes('binding = "RECOVERY_JOURNAL_DB"') ||
    !toml.includes("remote = true")) {
  throw new Error("BLOCKED: staging config does not match the dedicated Recovery D1 database");
}
if (toml.includes("sos-db")) throw new Error("BLOCKED: staging config unexpectedly references production sos-db");
if (/^\[vars\]/m.test(toml)) {
  throw new Error("BLOCKED: staging config already defines [vars]; refusing ambiguous runtime injection");
}

function invoke(command, args, env = process.env) {
  const result = spawnSync(command, args, { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
  if (result.error) throw result.error;
  return { status: result.status ?? 1, stdout: result.stdout ?? "", stderr: result.stderr ?? "" };
}
function run(command, args, env = process.env) {
  const result = invoke(command, args, env);
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.status !== 0) throw new Error(`${command} exited with ${result.status}`);
}
function runExpectedInterruption(command, args, env = process.env) {
  const result = invoke(command, args, env);
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  const output = result.stdout + result.stderr;
  const marker = "ASTON_EXPECTED_INTERRUPTION_AFTER_DURABLE_COMMIT";
  if (result.status !== 1 || !output.includes(marker)) {
    throw new Error(`${command} did not produce the expected controlled interruption (status=${result.status}, marker=${output.includes(marker)})`);
  }
  console.log("EXPECTED_INTERRUPTION_CONFIRMED: durable commit completed; Vitest ended this invocation with the explicit sentinel.");
}
function parseJsonOutput(output) {
  const clean = output.replace(/\u001b\[[0-9;]*m/g, "");
  const line = clean.split("\n").find((item) => item.trim().startsWith("[") || item.trim().startsWith("{"));
  if (!line) throw new Error(`Wrangler did not return JSON: ${clean}`);
  const offset = clean.indexOf(line);
  return JSON.parse(clean.slice(offset).trim());
}
function findScalar(value, key) {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findScalar(item, key);
      if (found !== undefined) return found;
    }
  } else if (value && typeof value === "object") {
    if (Object.hasOwn(value, key)) return value[key];
    for (const item of Object.values(value)) {
      const found = findScalar(item, key);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}
function sql(sqlText) {
  const result = invoke("npx", [
    "wrangler", "d1", "execute", databaseName, "--remote", "--config", configPath,
    "--json", "--command", sqlText,
  ]);
  if (result.status !== 0) throw new Error(`Remote staging SQL failed (${result.status}): ${result.stderr}`);
  return parseJsonOutput(result.stdout + result.stderr);
}
function scalar(sqlText, key) {
  const value = findScalar(sql(sqlText), key);
  if (value === undefined) throw new Error(`Remote staging SQL omitted expected field ${key}`);
  return Number(value);
}
function vitest(file, env) {
  run("npx", ["vitest", "run", "--config", "vitest.recovery-workflow-staging.config.mts", file], env);
}
async function configureResilienceRuntime(prefix, phase) {
  if (!/^resilience-test-[0-9]{13}-[a-f0-9]{8}$/.test(prefix)) {
    throw new Error("BLOCKED: refusing to inject an invalid resilience prefix");
  }
  if (phase !== "interrupt" && phase !== "verify") {
    throw new Error("BLOCKED: refusing to inject an invalid resilience phase");
  }
  // Avoid Worker/Miniflare environment propagation entirely. Vitest bundles this
  // generated module into the test, so the exact values are compile-time imports.
  const runtimeModule = `// Generated at runtime; do not edit.\nexport const ASTON_RESILIENCE_PREFIX = ${JSON.stringify(prefix)};\nexport const ASTON_RESILIENCE_PHASE = ${JSON.stringify(phase)};\n`;
  await writeFile("tests/recovery-workflow-staging/resilience-runtime-config.ts", runtimeModule, "utf8");
  console.log(`RESILIENCE_RUNTIME_CONFIGURED: prefix=${prefix}; phase=${phase}`);
}

const prefix = `resilience-test-${Date.now()}-${randomUUID().slice(0, 8)}`;
const like = `${prefix}-%`;
let cleanupError;
let testError;
let baselineRows;
let baselineSentinel;
let rowsBeforeCleanup;
let cleanupAllowed = false;

console.log(`STAGING_DATABASE=${databaseName}`);
console.log(`RESILIENCE_PREFIX=${prefix}`);
try {
  const schema = sql("SELECT name FROM sqlite_master WHERE type IN ('table','index') AND name IN ('recovery_workflow_journal','idx_recovery_workflow_journal_tenant_created') ORDER BY name;");
  const schemaText = JSON.stringify(schema);
  for (const expected of ["recovery_workflow_journal", "idx_recovery_workflow_journal_tenant_created"]) {
    if (!schemaText.includes(expected)) throw new Error(`BLOCKED: staging schema missing ${expected}`);
  }

  baselineRows = scalar("SELECT COUNT(*) AS total_rows FROM recovery_workflow_journal;", "total_rows");
  const baselinePrefix = scalar(
    `SELECT COUNT(*) AS run_rows FROM recovery_workflow_journal WHERE workflow_instance_id LIKE '${like}';`,
    "run_rows",
  );
  if (baselinePrefix !== 0) throw new Error("BLOCKED: unique resilience prefix already exists in staging");
  cleanupAllowed = true;
  baselineSentinel = scalar(
    `SELECT COUNT(*) AS sentinel_rows FROM recovery_workflow_journal WHERE workflow_instance_id = '${sentinelId}';`,
    "sentinel_rows",
  );
  if (baselineSentinel !== 1) throw new Error("BLOCKED: the pre-existing evidence row was not found exactly once");
  console.log(`BASELINE_ROWS=${baselineRows}; PRESERVED_PREVIOUS_EVIDENCE_ROWS=${baselineSentinel}`);

  const workflowEnv = {
    ...process.env,
    ASTON_STAGING_SMOKE_ID: `${prefix}-workflow`,
    ASTON_STAGING_SMOKE_PHASE: "write",
    ALLOW_REMOTE_STAGING_SMOKE: "1",
  };
  vitest("tests/recovery-workflow-staging/recovery-workflow-staging.test.ts", workflowEnv);
  vitest("tests/recovery-workflow-staging/recovery-workflow-staging.test.ts", {
    ...workflowEnv, ASTON_STAGING_SMOKE_PHASE: "verify",
  });

  await configureResilienceRuntime(prefix, "interrupt");
  const resilienceArgs = [
    "vitest", "run", "--config", "vitest.recovery-workflow-staging.config.mts",
    "tests/recovery-workflow-staging/resilience-suite.test.ts",
  ];
  runExpectedInterruption("npx", resilienceArgs, {
    ...process.env, ALLOW_REMOTE_STAGING_SMOKE: "1",
  });

  await configureResilienceRuntime(prefix, "verify");
  run("npx", resilienceArgs, {
    ...process.env, ALLOW_REMOTE_STAGING_SMOKE: "1",
  });

  rowsBeforeCleanup = scalar(
    `SELECT COUNT(*) AS test_rows FROM recovery_workflow_journal WHERE workflow_instance_id LIKE '${like}';`,
    "test_rows",
  );
  if (rowsBeforeCleanup !== 5) throw new Error(`Unexpected synthetic row count before cleanup: ${rowsBeforeCleanup}`);
  console.log(`ROWS_CREATED_BY_THIS_RUN_BEFORE_CLEANUP=${rowsBeforeCleanup}`);
} catch (error) {
  testError = error;
  console.error("RESILIENCE_SUITE_FAILED:", error);
} finally {
  if (!cleanupAllowed) {
    console.error("CLEANUP_SKIPPED: run prefix ownership was not established; no rows were deleted.");
  } else try {
    const deletion = sql(
      `DELETE FROM recovery_workflow_journal WHERE workflow_instance_id LIKE '${like}';`,
    );
    console.log("CLEANUP_DELETE_RESULT=", JSON.stringify(deletion));
    const remaining = scalar(
      `SELECT COUNT(*) AS remaining_rows FROM recovery_workflow_journal WHERE workflow_instance_id LIKE '${like}';`,
      "remaining_rows",
    );
    const sentinelAfter = scalar(
      `SELECT COUNT(*) AS sentinel_rows FROM recovery_workflow_journal WHERE workflow_instance_id = '${sentinelId}';`,
      "sentinel_rows",
    );
    const totalAfter = scalar("SELECT COUNT(*) AS total_rows FROM recovery_workflow_journal;", "total_rows");
    if (remaining !== 0) throw new Error(`CLEANUP_FAILED: ${remaining} resilience rows remain`);
    if (sentinelAfter !== baselineSentinel) throw new Error("CLEANUP_FAILED: pre-existing evidence row count changed");
    if (baselineRows !== undefined && totalAfter !== baselineRows) throw new Error(`CLEANUP_FAILED: total row count changed from ${baselineRows} to ${totalAfter}`);
    console.log(`CLEANUP_VERIFIED: remaining=${remaining}; preserved_previous_evidence=${sentinelAfter}; total_rows_before=${baselineRows}; total_rows_after=${totalAfter}`);
  } catch (error) {
    cleanupError = error;
    console.error("CLEANUP_FAILED:", error);
  }
}

if (cleanupError) process.exitCode = 4;
else if (testError) process.exitCode = 1;
else console.log("PASS: staging resilience suite completed and run-scoped synthetic rows were removed.");
