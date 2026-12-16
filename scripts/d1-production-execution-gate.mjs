import assert from "node:assert/strict";

export const PRODUCTION_TARGET = Object.freeze({
  accountId: "70e8821e0eeeccb401d9ba0b3f4dbfe8",
  databaseId: "04ef0fcc-cf13-494c-8752-a300d6e6fe90",
  databaseName: "sos-db",
  sourceCommit: "132f34301f9ca565386928a57a9b26a70e64c1a8",
  migrations: Object.freeze([
    { version: "0001", path: "migrations-production/0001_canonical_governance_schema.sql", sha256: "50b2c0d33b4b9daeea137224352e02b4c94bd1f88b790b0404d4f01bb069dcb7" },
    { version: "0002", path: "migrations-production/0002_runtime_consumer_tables.sql", sha256: "a0734d9e863879ca76ed21d95d2172b10d7d723701f480c17a7fa050ab34e2e6" },
    { version: "0003", path: "migrations-production/0003_indexes_and_constraints.sql", sha256: "58b885ef59d9f77f7775be4df0f32da78653da63c11f82fb9c07bdb4d04c41c3" },
  ]),
});

const ENGINEERING = Object.freeze([
  {
    type: "table",
    name: "aston_engineering_tasks",
    sql: "CREATE TABLE aston_engineering_tasks (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','progress','done')), priority TEXT NOT NULL DEFAULT 'P2' CHECK(priority IN ('P1','P2','P3')), created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1)",
  },
  {
    type: "table",
    name: "aston_engineering_audit",
    sql: "CREATE TABLE aston_engineering_audit (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, task_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL)",
  },
  {
    type: "index",
    name: "idx_aston_eng_tasks_tenant_status_updated",
    sql: "CREATE INDEX idx_aston_eng_tasks_tenant_status_updated ON aston_engineering_tasks(tenant,status,updated_at DESC)",
  },
  {
    type: "index",
    name: "idx_aston_eng_audit_tenant_created",
    sql: "CREATE INDEX idx_aston_eng_audit_tenant_created ON aston_engineering_audit(tenant,created_at DESC)",
  },
]);

export function normalizeCatalogSql(sql) {
  return String(sql ?? "")
    .replace(/\bIF\s+NOT\s+EXISTS\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([(),])\s*/g, "$1")
    .replace(/\s*;\s*$/, "")
    .trim()
    .replace(/'([^']|'')*'|"([^"]|"")*"|[^'"]+/g, part =>
      part.startsWith("'") || part.startsWith('"') ? part : part.toLowerCase());
}

export function validateProductionAuthorization({ remote, acknowledgeProduction, accountId, databaseId, databaseName, sourceCommit, checksums }) {
  assert.equal(remote, true, "Production runner requires --remote.");
  assert.equal(acknowledgeProduction, true, "Production runner requires --ack-production.");
  assert.equal(accountId, PRODUCTION_TARGET.accountId, "Cloudflare account identity mismatch; refusing production execution.");
  assert.equal(databaseId, PRODUCTION_TARGET.databaseId, "D1 UUID mismatch; refusing production execution.");
  assert.equal(databaseName, PRODUCTION_TARGET.databaseName, "D1 name mismatch; refusing production execution.");
  assert.equal(sourceCommit, PRODUCTION_TARGET.sourceCommit, "Pinned source commit mismatch; review and update the gate explicitly.");
  assert.ok(Array.isArray(checksums) && checksums.every(value => /^[a-f0-9]{64}$/.test(value)),
    "Migration checksums must be lowercase 64-character SHA-256 values; refusing production execution.");
  assert.deepEqual(checksums, PRODUCTION_TARGET.migrations.map(item => item.sha256), "Pinned migration SHA-256 mismatch; refusing production execution.");
  return true;
}

export function validateInitialProductionSnapshot(snapshot) {
  assert.ok(snapshot && Array.isArray(snapshot.tables) && Array.isArray(snapshot.indexes), "Malformed or missing sqlite_master snapshot.");
  assert.equal(snapshot.ledgerExists, false, "Unexpected schema_migrations ledger exists before the initial production application.");
  const tables = snapshot.tables.filter(item => item.name !== "_cf_KV" && !item.name.startsWith("sqlite_"));
  const indexes = snapshot.indexes.filter(item => !item.name.startsWith("sqlite_"));
  assert.deepEqual(tables.map(item => item.name).sort(), ["aston_engineering_audit", "aston_engineering_tasks"], "Unexpected pre-existing application tables; stop for manual drift review.");
  assert.deepEqual(indexes.map(item => item.name).sort(), ["idx_aston_eng_audit_tenant_created", "idx_aston_eng_tasks_tenant_status_updated"], "Unexpected pre-existing application indexes; stop for manual drift review.");
  for (const expected of ENGINEERING) {
    const collection = expected.type === "table" ? tables : indexes;
    const actual = collection.find(item => item.name === expected.name);
    assert.ok(actual, "Missing preserved Engineering " + expected.type + ": " + expected.name);
    assert.equal(normalizeCatalogSql(actual.sql), normalizeCatalogSql(expected.sql), "Preserved Engineering DDL mismatch: " + expected.name);
  }
  assert.ok(snapshot.rowCounts && snapshot.rowCounts.aston_engineering_audit === 0 && snapshot.rowCounts.aston_engineering_tasks === 0,
    "Preserved Engineering row counts differ from the verified zero-row baseline; stop without mutation.");
  return true;
}

export function validateMigrationLedger(rows, expectedChecksums) {
  assert.ok(Array.isArray(rows), "Malformed migration ledger result.");
  assert.equal(rows.length, 3, "Production migration ledger must contain exactly three rows.");
  assert.deepEqual(rows.map(row => row.version), ["0001", "0002", "0003"], "Migration ledger versions are not exact and ordered.");
  rows.forEach((row, index) => assert.equal(row.checksum, expectedChecksums[index], "Migration ledger checksum mismatch for " + row.version));
  return true;
}

export function validateFinalInventory({ tables, indexes, ledgerRows, expectedChecksums }) {
  assert.ok(Array.isArray(tables) && Array.isArray(indexes), "Malformed post-apply catalog result.");
  const applicationTables = tables.filter(item => item.name !== "_cf_KV" && !item.name.startsWith("sqlite_"));
  const applicationIndexes = indexes.filter(item => !item.name.startsWith("sqlite_"));
  assert.equal(applicationTables.length, 42, "Expected exactly 42 application tables.");
  assert.equal(applicationIndexes.length, 41, "Expected exactly 41 application indexes.");
  validateMigrationLedger(ledgerRows, expectedChecksums);
  return true;
}
