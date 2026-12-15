import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";

const root = process.cwd();
const database = "aston-d1-production-migration-test";
const temp = mkdtempSync(join(tmpdir(), "aston-d1-production-migration-"));
const state = join(temp, "state");
const config = join(root, ".wrangler-d1-production-test-" + process.pid + "-" + randomUUID() + ".toml");
writeFileSync(config, [
  'name = "aston-d1-production-migration-test"',
  'main = "src/index.ts"',
  'compatibility_date = "2026-12-01"',
  "",
  "[[d1_databases]]",
  'binding = "DB"',
  'database_name = "' + database + '"',
  'database_id = "00000000-0000-0000-0000-000000000099"',
  "",
].join("\n"));

function run(args, expected = 0) {
  mkdirSync(state, { recursive: true });
  const r = spawnSync("node", ["scripts/apply-d1-production-migrations.mjs", "--database", database, "--config", config, "--local", "--persist-to", state, ...args], { cwd: root, encoding: "utf8", timeout: 120000, env: { ...process.env, CI: "true" } });
  if (r.error) throw r.error;
  const output = (r.stdout || "") + "\n" + (r.stderr || "");
  assert.equal(r.status, expected, output);
  return output;
}
function raw(args) {
  const r = spawnSync("npx", ["wrangler", "d1", "execute", database, "--local", "--config", config, "--persist-to", state, ...args], { cwd: root, encoding: "utf8", timeout: 120000, env: { ...process.env, CI: "true", NO_D1_WARNING: "true" } });
  if (r.error) throw r.error;
  assert.equal(r.status, 0, (r.stdout || "") + (r.stderr || ""));
  return (r.stdout || "") + "\n" + (r.stderr || "");
}
function rows(sql) {
  const output = raw(["--command", sql, "--json"]);
  const start = output.indexOf("["); const end = output.lastIndexOf("]");
  assert.ok(start >= 0 && end > start, output);
  const parsed = JSON.parse(output.slice(start, end + 1)); const out = [];
  function visit(v) { if (Array.isArray(v)) return v.forEach(visit); if (!v || typeof v !== "object") return; if (Array.isArray(v.results)) out.push(...v.results); for (const [k,c] of Object.entries(v)) if (k !== "results") visit(c); }
  visit(parsed); return out;
}
try {
  raw(["--command", "CREATE TABLE aston_engineering_audit (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, task_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL); CREATE TABLE aston_engineering_tasks (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL, priority TEXT NOT NULL, created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1);"]);
  console.log("PASS production-like fixture created (two existing engineering tables)");
  const first = run([]);
  assert.match(first, /APPLIED 0001/); assert.match(first, /APPLIED 0002/); assert.match(first, /APPLIED 0003/);
  console.log("PASS first application recorded all three checksums");
  const second = run([]);
  assert.match(second, /SKIP 0001/); assert.match(second, /SKIP 0002/); assert.match(second, /SKIP 0003/);
  console.log("PASS second application skipped all three matching checksums");
  const tables = rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map(x => x.name);
  assert.equal(tables.length, 42, "Expected 2 preserved fixture tables + 21 canonical + 18 runtime + schema_migrations.");
  for (const name of ["aston_engineering_audit","aston_engineering_tasks","schema_migrations","decision_certificates","agent_passports","decision_certificate_issuance","decision_certificate_outbox","durable_decision_packages","decision_certificate_reservations","decision_certificate_reservation_events"]) assert.ok(tables.includes(name), "Missing table " + name);
  const indexes = rows("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name").map(x => x.name);
  assert.equal(indexes.length, 39, "Expected 21 canonical and 18 runtime indexes.");
  console.log("PASS table inventory: " + tables.length + " total; 39 explicit indexes");
  const passportCols = rows("PRAGMA table_info('agent_passports')").map(x => x.name);
  assert.deepEqual(passportCols, ["agent_id","tenant","payload","trust_score","updated_at"]);
  raw(["--command", "INSERT INTO agent_passports (agent_id,tenant,payload,trust_score,updated_at) VALUES ('shared-agent','tenant-a','{}',1,1),('shared-agent','tenant-b','{}',2,2); INSERT INTO risk_envelopes_v2 (tenant,agent_id,payload,updated_at) VALUES ('tenant-a','shared-agent','{}',1),('tenant-b','shared-agent','{}',2); INSERT INTO decision_certificates (id,tenant,replay_key,payload,issued_at) VALUES ('cert-a','tenant-a','r-a','{}',1),('cert-b','tenant-b','r-b','{}',2);"]);
  assert.equal(rows("SELECT count(*) AS n FROM agent_passports WHERE tenant='tenant-a' AND agent_id='shared-agent'")[0].n, 1);
  assert.equal(rows("SELECT count(*) AS n FROM agent_passports WHERE tenant='tenant-b' AND agent_id='shared-agent'")[0].n, 1);
  assert.equal(rows("SELECT count(*) AS n FROM decision_certificates WHERE tenant='tenant-a'")[0].n, 1);
  assert.equal(rows("SELECT count(*) AS n FROM decision_certificates WHERE tenant='tenant-b'")[0].n, 1);
  console.log("PASS tenant isolation fixtures for passports, risk envelopes, and decision certificates");
  raw(["--command", "INSERT INTO decision_certificate_issuance (decision_id,tenant,replay_key,request_digest,certificate_digest,payload,status,created_at,updated_at) VALUES ('d1','tenant-a','r1','h1','h2','{}','INVALID',1,1);"], 1);
  console.log("PASS CHECK constraint rejects invalid durable certificate status");
  assert.equal(rows("SELECT count(*) AS n FROM aston_engineering_audit")[0].n, 0);
  assert.equal(rows("SELECT count(*) AS n FROM aston_engineering_tasks")[0].n, 0);
  console.log("PASS original engineering tables preserved and untouched");
} finally {
  rmSync(config, { force: true });
  rmSync(temp, { recursive: true, force: true });
}
