import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = process.cwd();
const args = process.argv.slice(2);
function value(flag) { const i = args.indexOf(flag); return i < 0 ? null : args[i + 1] || null; }
const database = value("--database");
const config = value("--config");
const mode = args.includes("--remote") ? "--remote" : args.includes("--local") ? "--local" : null;
const persistTo = value("--persist-to");
assert.ok(database && config && mode, "Usage: --database NAME --config FILE (--local|--remote) [--persist-to DIR]");
if (mode === "--remote") {
  assert.equal(database, "aston-d1-rehearsal", "Remote migration runner is restricted to aston-d1-rehearsal; production and staging are prohibited.");
  const configText = readFileSync(resolve(root, config), "utf8");
  assert.match(configText, /database_name\s*=\s*"aston-d1-rehearsal"/, "Remote config must target the disposable rehearsal database.");
  assert.doesNotMatch(configText, /04ef0fcc-cf13-494c-8752-a300d6e6fe90|457d72d6-388b-4dad-bdd0-b32d3e905e00|sos-db|aston-rag-staging-db|db1/, "Production/staging references are forbidden in the rehearsal config.");
}
const files = [
  "migrations-production/0001_canonical_governance_schema.sql",
  "migrations-production/0002_runtime_consumer_tables.sql",
  "migrations-production/0003_indexes_and_constraints.sql",
];
function run(extra, expected = 0) {
  const cmd = ["wrangler", "d1", "execute", database, mode, "--config", config];
  if (persistTo) cmd.push("--persist-to", persistTo);
  cmd.push(...extra);
  const result = spawnSync("npx", cmd, { cwd: root, encoding: "utf8", timeout: 120000, env: { ...process.env, CI: "true", NO_D1_WARNING: "true" } });
  if (result.error) throw result.error;
  const output = (result.stdout || "") + "\n" + (result.stderr || "");
  assert.equal(result.status, expected, "Wrangler D1 command failed or unexpectedly passed:\n" + output);
  return output;
}
function rows(output) {
  const start = output.indexOf("["); const end = output.lastIndexOf("]");
  assert.ok(start >= 0 && end > start, "Expected Wrangler --json result:\n" + output);
  const parsed = JSON.parse(output.slice(start, end + 1)); const result = [];
  function visit(v) { if (Array.isArray(v)) return v.forEach(visit); if (!v || typeof v !== "object") return; if (Array.isArray(v.results)) result.push(...v.results); for (const [k, child] of Object.entries(v)) if (k !== "results") visit(child); }
  visit(parsed); return result;
}
function query(sql) { return rows(run(["--command", sql, "--json"])); }
const ledgerExists = () => query("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").length > 0;
for (const file of files) {
  const version = file.split("/").at(-1).slice(0, 4);
  const checksum = createHash("sha256").update(readFileSync(resolve(root, file))).digest("hex");
  if (ledgerExists()) {
    const existing = query("SELECT version, checksum FROM schema_migrations WHERE version = '" + version + "'")[0];
    if (existing) {
      assert.equal(existing.checksum, checksum, "Checksum mismatch for already-applied migration " + version + "; refusing to mutate history.");
      console.log("SKIP " + version + " checksum matches recorded migration");
      continue;
    }
  } else {
    assert.equal(version, "0001", "schema_migrations must be bootstrapped by migration 0001.");
  }
  run(["--file", resolve(root, file)]);
  const appliedAt = Date.now();
  run(["--command", "INSERT INTO schema_migrations (version, checksum, applied_at) VALUES ('" + version + "', '" + checksum + "', " + appliedAt + ")"]);
  const recorded = query("SELECT version, checksum, applied_at FROM schema_migrations WHERE version = '" + version + "'");
  assert.equal(recorded.length, 1, "Migration ledger row missing after " + version);
  assert.equal(recorded[0].checksum, checksum, "Recorded checksum mismatch after " + version);
  console.log("APPLIED " + version + " sha256=" + checksum);
}
const ledger = query("SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version");
assert.deepEqual(ledger.map(x => x.version), ["0001", "0002", "0003"], "Migration ledger must contain exactly the ordered migration versions.");
console.log("PASS D1 production migration ledger verified (3/3).");
