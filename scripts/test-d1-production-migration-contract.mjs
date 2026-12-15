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
  const r = spawnSync("node", ["scripts/apply-d1-production-migrations.mjs", "--database", database, "--config", config, "--local", "--persist-to", state, ...args], { cwd: root, encoding: "utf8", timeout: 300000, env: { ...process.env, CI: "true" } });
  if (r.error) throw r.error;
  const output = (r.stdout || "") + "\n" + (r.stderr || "");
  assert.equal(r.status, expected, output);
  return output;
}
function raw(args, expected = 0) {
  const r = spawnSync("npx", ["wrangler", "d1", "execute", database, "--local", "--config", config, "--persist-to", state, ...args], { cwd: root, encoding: "utf8", timeout: 300000, env: { ...process.env, CI: "true", NO_D1_WARNING: "true" } });
  if (r.error) throw r.error;
  assert.equal(r.status, expected, (r.stdout || "") + (r.stderr || ""));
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
  raw(["--command", "CREATE TABLE aston_engineering_audit (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, task_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL); CREATE TABLE aston_engineering_tasks (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','progress','done')), priority TEXT NOT NULL DEFAULT 'P2' CHECK(priority IN ('P1','P2','P3')), created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1); CREATE INDEX idx_aston_eng_audit_tenant_created ON aston_engineering_audit(tenant,created_at DESC); CREATE INDEX idx_aston_eng_tasks_tenant_status_updated ON aston_engineering_tasks(tenant,status,updated_at DESC);"]);
  console.log("PASS production-like fixture created (two existing engineering tables)");
  const first = run([]);
  assert.match(first, /APPLIED 0001/); assert.match(first, /APPLIED 0002/); assert.match(first, /APPLIED 0003/);
  console.log("PASS first application recorded all three checksums");
  const second = run([]);
  assert.match(second, /SKIP 0001/); assert.match(second, /SKIP 0002/); assert.match(second, /SKIP 0003/);
  console.log("PASS second application skipped all three matching checksums");
  const tables = rows("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> '_cf_KV' ORDER BY name").map(x => x.name);
  assert.equal(tables.length, 42, "Expected 2 preserved fixture tables + 21 canonical + 18 runtime + schema_migrations.");
  for (const name of ["aston_engineering_audit","aston_engineering_tasks","schema_migrations","decision_certificates","agent_passports","decision_certificate_issuance","decision_certificate_outbox","durable_decision_packages","decision_certificate_reservations","decision_certificate_reservation_events"]) assert.ok(tables.includes(name), "Missing table " + name);
  const indexes = rows("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%' ORDER BY name").map(x => x.name);
  assert.equal(indexes.length, 41, "Expected 39 migration indexes plus 2 preserved Engineering indexes.");
  console.log("PASS table inventory: " + tables.length + " total; 39 migration indexes plus 2 preserved Engineering indexes");
  const passportCols = rows("PRAGMA table_info('agent_passports')").map(x => x.name);
  assert.deepEqual(passportCols, ["agent_id","tenant","payload","trust_score","updated_at"]);
  raw(["--command", [
    "INSERT INTO economy_ledger(id,tenant,payload,ts) VALUES('econ-a','tenant-a','{}',1)",
    "INSERT INTO decision_ledger(id,tenant,payload,ts) VALUES('ledger-a','tenant-a','{}',1)",
    "INSERT INTO risk_envelopes_v2(tenant,agent_id,payload,updated_at) VALUES('tenant-a','shared-agent','{}',1),('tenant-b','shared-agent','{}',2)",
    "INSERT INTO risk_envelopes(agent_id,tenant,payload) VALUES('legacy-a','tenant-a','{}')",
    "INSERT INTO risk_assessments(id,tenant,agent_id,payload,created_at) VALUES('risk-a','tenant-a','agent-a','{}',1)",
    "INSERT INTO code_certs(id,tenant,payload,status,ts) VALUES('code-a','tenant-a','{}','ISSUED',1)",
    "INSERT INTO decision_packages(id,tenant,package_hash,payload,created_at) VALUES('pkg-a','tenant-a','hash','{}',1)",
    "INSERT INTO decision_certificates(id,tenant,replay_key,payload,issued_at) VALUES('cert-a','tenant-a','r-a','{}',1),('cert-b','tenant-b','r-b','{}',2)",
    "INSERT INTO agent_passports(agent_id,tenant,payload,trust_score,updated_at) VALUES('shared-agent','tenant-a','{}',1,1),('shared-agent','tenant-b','{}',2,2)",
    "INSERT INTO micro_tools(id,tenant,payload,created_at) VALUES('tool-a','tenant-a','{}',1)",
    "INSERT INTO defense_incidents(id,tenant,payload,severity,status,updated_at) VALUES('incident-a','tenant-a','{}','low','open',1)",
    "INSERT INTO risk_policies(id,tenant,payload,issued_at) VALUES('policy-a','tenant-a','{}',1)",
    "INSERT INTO agent_constitutions(id,tenant,payload,created_at) VALUES('constitution-a','tenant-a','{}',1)",
    "INSERT INTO decision_certificate_issuance(decision_id,tenant,replay_key,request_digest,certificate_digest,payload,status,created_at,updated_at) VALUES('decision-a','tenant-a','r-a','req','cert','{}','ARCHIVE_PENDING',1,1)",
    "INSERT INTO decision_certificate_outbox(outbox_id,decision_id,tenant,object_key,certificate_digest,status,attempts,created_at,updated_at) VALUES('outbox-a','decision-a','tenant-a','obj/a','cert','PENDING',0,1,1)",
    "INSERT INTO durable_decision_packages(package_id,tenant,decision_id,package_hash,payload,status,created_at,updated_at) VALUES('durable-pkg-a','tenant-a','decision-a','hash','{}','ARCHIVE_PENDING',1,1)",
    "INSERT INTO decision_certificate_reservations(reservation_id,tenant,replay_key,request_digest,decision_id,status,created_at,updated_at) VALUES('reservation-a','tenant-a','r-a','req','decision-a','SIGNING',1,1)",
    "INSERT INTO decision_certificate_reservation_events(event_id,tenant,decision_id,reservation_id,event_type,actor,reason,created_at) VALUES('event-a','tenant-a','decision-a','reservation-a','SIGNING_QUARANTINED','actor-a','fixture',1)"
  ].join("; ")]);
  assert.equal(rows("SELECT count(*) AS n FROM agent_passports WHERE tenant='tenant-a' AND agent_id='shared-agent'")[0].n, 1);
  assert.equal(rows("SELECT count(*) AS n FROM agent_passports WHERE tenant='tenant-b' AND agent_id='shared-agent'")[0].n, 1);
  assert.equal(rows("SELECT count(*) AS n FROM risk_envelopes_v2 WHERE tenant='tenant-a' AND agent_id='shared-agent'")[0].n, 1);
  assert.equal(rows("SELECT count(*) AS n FROM risk_envelopes_v2 WHERE tenant='tenant-b' AND agent_id='shared-agent'")[0].n, 1);
  assert.equal(rows("SELECT count(*) AS n FROM decision_certificates WHERE tenant='tenant-a'")[0].n, 1);
  assert.equal(rows("SELECT count(*) AS n FROM decision_certificates WHERE tenant='tenant-b'")[0].n, 1);
  console.log("PASS runtime INSERT/SELECT contracts and tenant isolation for passports, risk envelopes, and decision certificates");
  raw(["--command", "INSERT INTO decision_certificate_issuance (decision_id,tenant,replay_key,request_digest,certificate_digest,payload,status,created_at,updated_at) VALUES ('bad-status','tenant-a','bad-status','h1','h2','{}','INVALID',1,1);"], 1);
  raw(["--command", "INSERT INTO agent_plan_approvals (id,tenant,plan_id,plan_digest,approver_actor,auth_method,access_decision_id,created_at,expires_at) VALUES ('bad-auth','tenant-a','p','d','actor','api','access',1,2);"], 1);
  console.log("PASS CHECK constraints reject invalid durable-certificate status and approval auth method");
  const namedIndexes = rows("SELECT name FROM sqlite_master WHERE type='index' AND name LIKE 'idx_%'").length;
  assert.equal(namedIndexes, 41, "Expected 39 migration indexes plus 2 preserved Engineering indexes.");
  console.log("PASS all required columns for 42 application tables and 39 explicit indexes verified");
  assert.equal(rows("SELECT count(*) AS n FROM aston_engineering_audit")[0].n, 0);
  assert.equal(rows("SELECT count(*) AS n FROM aston_engineering_tasks")[0].n, 0);
  console.log("PASS original engineering tables preserved and untouched");
  // A pre-existing table with the right name but wrong columns must stop migration 0001.
  const mismatchDatabase = "aston-d1-production-mismatch-test";
  const mismatchState = join(temp, "mismatch-state");
  mkdirSync(mismatchState, { recursive: true });
  const mismatchConfig = join(root, ".wrangler-d1-mismatch-test-" + process.pid + "-" + randomUUID() + ".toml");
  writeFileSync(mismatchConfig, [
    'name = "aston-d1-production-mismatch-test"',
    'main = "src/index.ts"',
    'compatibility_date = "2026-12-01"',
    "",
    "[[d1_databases]]",
    'binding = "DB"',
    'database_name = "' + mismatchDatabase + '"',
    'database_id = "00000000-0000-0000-0000-000000000098"',
    "",
  ].join("\n"));
  try {
    const mismatchRaw = spawnSync("npx", ["wrangler", "d1", "execute", mismatchDatabase, "--local", "--config", mismatchConfig, "--persist-to", mismatchState, "--command", "CREATE TABLE documents (id TEXT PRIMARY KEY, incompatible_column TEXT);"], { cwd: root, encoding: "utf8", timeout: 300000, env: { ...process.env, CI: "true", NO_D1_WARNING: "true" } });
    if (mismatchRaw.status !== 0) throw new Error((mismatchRaw.stdout || "") + (mismatchRaw.stderr || ""));
    const mismatchRun = spawnSync("node", ["scripts/apply-d1-production-migrations.mjs", "--database", mismatchDatabase, "--config", mismatchConfig, "--local", "--persist-to", mismatchState], { cwd: root, encoding: "utf8", timeout: 300000, env: { ...process.env, CI: "true" } });
    const mismatchOutput = (mismatchRun.stdout || "") + "\n" + (mismatchRun.stderr || "");
    if (mismatchRun.status === 0) throw new Error("Incompatible pre-existing schema unexpectedly passed.");
    if (!/Schema contract mismatch for table documents/.test(mismatchOutput)) throw new Error("Unexpected failure instead of schema mismatch:\n" + mismatchOutput);
    const ledgerCheck = spawnSync("npx", ["wrangler", "d1", "execute", mismatchDatabase, "--local", "--config", mismatchConfig, "--persist-to", mismatchState, "--command", "SELECT count(*) AS n FROM schema_migrations WHERE version='0001';", "--json"], { cwd: root, encoding: "utf8", timeout: 300000, env: { ...process.env, CI: "true", NO_D1_WARNING: "true" } });
    if (ledgerCheck.status !== 0) throw new Error((ledgerCheck.stdout || "") + (ledgerCheck.stderr || ""));
    if (!/"n"\s*:\s*0/.test(ledgerCheck.stdout)) throw new Error("Migration 0001 was incorrectly recorded after schema mismatch.");
    console.log("PASS incompatible pre-existing table schema rejected before migration ledger insertion");
  } finally {
    rmSync(mismatchConfig, { force: true });
    rmSync(mismatchState, { recursive: true, force: true });
  }

  // Same ordered column names must not hide type/default/CHECK drift.
  function expectContractFailure(label, setupSql, expectedName, expectedVersion = "0001") {
    const db = "aston-d1-contract-" + label + "-" + process.pid;
    const dbState = join(temp, label + "-state");
    const dbConfig = join(root, ".wrangler-d1-" + label + "-" + process.pid + "-" + randomUUID() + ".toml");
    mkdirSync(dbState, { recursive: true });
    writeFileSync(dbConfig, [
      'name = "' + db + '"',
      'main = "src/index.ts"',
      'compatibility_date = "2026-12-01"',
      "",
      "[[d1_databases]]",
      'binding = "DB"',
      'database_name = "' + db + '"',
      'database_id = "00000000-0000-0000-0000-000000000097"',
      "",
    ].join("\n"));
    try {
      const setup = spawnSync("npx", ["wrangler", "d1", "execute", db, "--local", "--config", dbConfig, "--persist-to", dbState, "--command", setupSql], { cwd: root, encoding: "utf8", timeout: 300000, env: { ...process.env, CI: "true", NO_D1_WARNING: "true" } });
      if (setup.status !== 0) throw new Error("Could not create " + label + " drift fixture: " + (setup.stdout || "") + (setup.stderr || ""));
      const attempted = spawnSync("node", ["scripts/apply-d1-production-migrations.mjs", "--database", db, "--config", dbConfig, "--local", "--persist-to", dbState], { cwd: root, encoding: "utf8", timeout: 300000, env: { ...process.env, CI: "true" } });
      const output = (attempted.stdout || "") + "\n" + (attempted.stderr || "");
      assert.notEqual(attempted.status, 0, label + " drift unexpectedly passed");
      assert.match(output, new RegExp("Schema contract mismatch for " + expectedName));
      const ledger = spawnSync("npx", ["wrangler", "d1", "execute", db, "--local", "--config", dbConfig, "--persist-to", dbState, "--command", "SELECT version FROM schema_migrations ORDER BY version", "--json"], { cwd: root, encoding: "utf8", timeout: 300000, env: { ...process.env, CI: "true", NO_D1_WARNING: "true" } });
      if (ledger.status !== 0) throw new Error((ledger.stdout || "") + (ledger.stderr || ""));
      const expectedLedger = expectedVersion === "0001" ? [] : ["0001", "0002"];
      for (const version of expectedLedger) assert.match(ledger.stdout, new RegExp('"' + version + '"'));
      assert.doesNotMatch(ledger.stdout, new RegExp('"' + (expectedVersion) + '"'), "Drifted migration was incorrectly recorded");
      console.log("PASS " + label + " drift rejected before migration " + expectedVersion + " ledger insertion");
    } finally {
      rmSync(dbConfig, { force: true });
      rmSync(dbState, { recursive: true, force: true });
    }
  }
  const docsBase = "CREATE TABLE documents (id TEXT PRIMARY KEY, source TEXT, chunk TEXT, created_at INTEGER, tenant TEXT NOT NULL DEFAULT '', index_status TEXT DEFAULT 'PENDING_VECTOR')";
  expectContractFailure("type", docsBase.replace("created_at INTEGER", "created_at TEXT"), "table documents");
  expectContractFailure("default", docsBase.replace("DEFAULT ''", "DEFAULT 'unexpected'"), "table documents");
  expectContractFailure("check", docsBase.replace("index_status TEXT DEFAULT 'PENDING_VECTOR'", "index_status TEXT DEFAULT 'PENDING_VECTOR' CHECK(length(id) > 0)"), "table documents");
  const docsWithWrongIndex = docsBase + "; CREATE INDEX idx_documents_tenant_created ON documents(id)";
  expectContractFailure("index", docsWithWrongIndex, "index idx_documents_tenant_created", "0003");
} finally {
  rmSync(config, { force: true });
  rmSync(temp, { recursive: true, force: true });
}
