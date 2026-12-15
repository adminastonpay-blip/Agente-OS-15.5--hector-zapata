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
function tableContracts(sql) {
  const contracts = [];
  const pattern = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gi;
  let match;
  while ((match = pattern.exec(sql))) {
    const table = match[1];
    const open = pattern.lastIndex - 1;
    let depth = 1, quote = null, close = open + 1;
    for (; close < sql.length && depth > 0; close++) {
      const ch = sql[close];
      if (quote) { if (ch === quote && sql[close - 1] !== "\\") quote = null; }
      else if (ch === "'" || ch === '"' || ch === "\`") quote = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") depth--;
    }
    if (depth !== 0) throw new Error("Unclosed CREATE TABLE definition for " + table);
    const body = sql.slice(open + 1, close - 1);
    const columns = [];
    let start = 0, nested = 0, q = null;
    for (let i = 0; i <= body.length; i++) {
      const ch = body[i];
      if (q) { if (ch === q && body[i - 1] !== "\\") q = null; }
      else if (ch === "'" || ch === '"' || ch === "\`") q = ch;
      else if (ch === "(") nested++;
      else if (ch === ")") nested--;
      else if ((ch === "," && nested === 0) || i === body.length) {
        const item = body.slice(start, i).trim();
        const first = item.match(/^([A-Za-z_][A-Za-z0-9_]*)/);
        if (first && !/^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)$/i.test(first[1])) columns.push(first[1]);
        start = i + 1;
      }
    }
    contracts.push({ table, columns });
    pattern.lastIndex = close;
  }
  return contracts;
}
function normalizeSchemaSql(sql) {
  return sql
    .replace(/\bIF\s+NOT\s+EXISTS\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([(),])\s*/g, "$1")
    .replace(/\s*;\s*$/, "")
    .trim()
    .replace(/'([^']|'')*'|"([^"]|"")*"|\`[^\`]*\`|[^'" \`]+| /g, (part) =>
      part.startsWith("'") || part.startsWith('"') || part.startsWith("\`") ? part : part.toLowerCase());
}
function schemaContracts(sql) {
  const contracts = [];
  const tablePattern = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/gi;
  let match;
  while ((match = tablePattern.exec(sql))) {
    const open = tablePattern.lastIndex - 1;
    let depth = 1, quote = null, close = open + 1;
    for (; close < sql.length && depth > 0; close++) {
      const ch = sql[close];
      if (quote) { if (ch === quote && sql[close - 1] !== "\\") quote = null; }
      else if (ch === "'" || ch === '"' || ch === "\`") quote = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") depth--;
    }
    if (depth !== 0) throw new Error("Unclosed CREATE TABLE definition for " + match[1]);
    contracts.push({ type: "table", name: match[1], sql: sql.slice(match.index, close) });
    tablePattern.lastIndex = close;
  }
  const indexPattern = /CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+([A-Za-z_][A-Za-z0-9_]*)\b[\s\S]*?;/gi;
  while ((match = indexPattern.exec(sql))) {
    contracts.push({ type: "index", name: match[1], sql: match[0] });
  }
  return contracts;
}
function verifySchemaContracts(file) {
  const sql = readFileSync(resolve(root, file), "utf8");
  for (const contract of schemaContracts(sql)) {
    const actual = query("SELECT sql FROM sqlite_master WHERE type = '" + contract.type + "' AND name = '" + contract.name + "'")[0]?.sql;
    if (!actual || normalizeSchemaSql(actual) !== normalizeSchemaSql(contract.sql)) {
      throw new Error("Schema contract mismatch for " + contract.type + " " + contract.name +
        "; expected: " + normalizeSchemaSql(contract.sql) + "; actual: " + (actual ? normalizeSchemaSql(actual) : "<missing>"));
    }
  }
}


function verifyPreservedEngineeringContracts() {
  const contracts = [
    {
      type: "table",
      name: "aston_engineering_audit",
      sql: \`CREATE TABLE aston_engineering_audit (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, task_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL)\`,
    },
    {
      type: "table",
      name: "aston_engineering_tasks",
      sql: \`CREATE TABLE aston_engineering_tasks (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','progress','done')), priority TEXT NOT NULL DEFAULT 'P2' CHECK(priority IN ('P1','P2','P3')), created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1)\`,
    },
    {
      type: "index",
      name: "idx_aston_eng_audit_tenant_created",
      sql: "CREATE INDEX idx_aston_eng_audit_tenant_created ON aston_engineering_audit(tenant,created_at DESC)",
    },
    {
      type: "index",
      name: "idx_aston_eng_tasks_tenant_status_updated",
      sql: "CREATE INDEX idx_aston_eng_tasks_tenant_status_updated ON aston_engineering_tasks(tenant,status,updated_at DESC)",
    },
  ];
  for (const contract of contracts) {
    const actual = query("SELECT sql FROM sqlite_master WHERE type = '" + contract.type + "' AND name = '" + contract.name + "'")[0]?.sql;
    if (!actual || normalizeSchemaSql(actual) !== normalizeSchemaSql(contract.sql)) {
      throw new Error("Preserved Engineering schema contract mismatch for " + contract.type + " " + contract.name);
    }
  }
}

const ledgerExists = () => query("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_migrations'").length > 0;
for (const file of files) {
  const version = file.split("/").at(-1).slice(0, 4);
  const checksum = createHash("sha256").update(readFileSync(resolve(root, file))).digest("hex");
  if (ledgerExists()) {
    const existing = query("SELECT version, checksum FROM schema_migrations WHERE version = '" + version + "'")[0];
    if (existing) {
      assert.equal(existing.checksum, checksum, "Checksum mismatch for already-applied migration " + version + "; refusing to mutate history.");
      verifySchemaContracts(file);
      console.log("SKIP " + version + " checksum matches and table schema matches");
      continue;
    }
  } else {
    assert.equal(version, "0001", "schema_migrations must be bootstrapped by migration 0001.");
  }
  run(["--file", resolve(root, file)]);
  // CREATE TABLE IF NOT EXISTS does not repair a pre-existing incompatible table.
  // Verify exact ordered columns before recording the migration as applied.
  verifySchemaContracts(file);
  const appliedAt = Date.now();
  run(["--command", "INSERT INTO schema_migrations (version, checksum, applied_at) VALUES ('" + version + "', '" + checksum + "', " + appliedAt + ")"]);
  const recorded = query("SELECT version, checksum, applied_at FROM schema_migrations WHERE version = '" + version + "'");
  assert.equal(recorded.length, 1, "Migration ledger row missing after " + version);
  assert.equal(recorded[0].checksum, checksum, "Recorded checksum mismatch after " + version);
  console.log("APPLIED " + version + " sha256=" + checksum);
}
const ledger = query("SELECT version, checksum, applied_at FROM schema_migrations ORDER BY version");
assert.deepEqual(ledger.map(x => x.version), ["0001", "0002", "0003"], "Migration ledger must contain exactly the ordered migration versions.");
verifyPreservedEngineeringContracts();
console.log("PASS D1 production migration ledger and preserved Engineering schema contracts verified (3/3).");
