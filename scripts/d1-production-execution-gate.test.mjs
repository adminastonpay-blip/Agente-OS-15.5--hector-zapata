import test from "node:test";
import assert from "node:assert/strict";
import {
  PRODUCTION_TARGET,
  normalizeCatalogSql,
  validateProductionAuthorization,
  validateInitialProductionSnapshot,
  validateMigrationLedger,
  validateFinalInventory,
} from "./d1-production-execution-gate.mjs";

const checksums = PRODUCTION_TARGET.migrations.map(item => item.sha256);
const auth = {
  remote: true, acknowledgeProduction: true,
  accountId: PRODUCTION_TARGET.accountId,
  databaseId: PRODUCTION_TARGET.databaseId,
  databaseName: PRODUCTION_TARGET.databaseName,
  sourceCommit: PRODUCTION_TARGET.sourceCommit,
  checksums,
};
const snapshot = {
  ledgerExists: false,
  tables: [
    { name: "aston_engineering_tasks", sql: "CREATE TABLE aston_engineering_tasks (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160), status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','progress','done')), priority TEXT NOT NULL DEFAULT 'P2' CHECK(priority IN ('P1','P2','P3')), created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1)" },
    { name: "aston_engineering_audit", sql: "CREATE TABLE aston_engineering_audit (id TEXT PRIMARY KEY, tenant TEXT NOT NULL, task_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL" .replace(/$/, ")") },
    { name: "_cf_KV", sql: "CREATE TABLE _cf_KV (key TEXT)" },
  ],
  indexes: [
    { name: "idx_aston_eng_tasks_tenant_status_updated", sql: "CREATE INDEX idx_aston_eng_tasks_tenant_status_updated ON aston_engineering_tasks(tenant,status,updated_at DESC)" },
    { name: "idx_aston_eng_audit_tenant_created", sql: "CREATE INDEX idx_aston_eng_audit_tenant_created ON aston_engineering_audit(tenant,created_at DESC)" },
  ],
  rowCounts: { aston_engineering_tasks: 0, aston_engineering_audit: 0 },
};

test("authorization accepts only the exact pinned production target", () => {
  assert.equal(validateProductionAuthorization(auth), true);
  for (const [key, value] of Object.entries({
    remote: false, acknowledgeProduction: false, accountId: "wrong",
    databaseId: "457d72d6-388b-4dad-bdd0-b32d3e905e00",
    databaseName: "aston-rag-staging-db", sourceCommit: "deadbeef",
    checksums: [checksums[0], "bad", checksums[2]],
  })) assert.throws(() => validateProductionAuthorization({ ...auth, [key]: value }));
});

test("initial snapshot preserves both Engineering tables and indexes without ledger", () => {
  assert.equal(validateInitialProductionSnapshot(snapshot), true);
  assert.throws(() => validateInitialProductionSnapshot({ ...snapshot, ledgerExists: true }));
  assert.throws(() => validateInitialProductionSnapshot({ ...snapshot, rowCounts: { ...snapshot.rowCounts, aston_engineering_tasks: 1 } }));
  assert.throws(() => validateInitialProductionSnapshot({ ...snapshot, tables: [...snapshot.tables, { name: "unexpected", sql: "CREATE TABLE unexpected(x)" }] }));
  assert.throws(() => validateInitialProductionSnapshot({ ...snapshot, indexes: [...snapshot.indexes, { name: "unexpected_idx", sql: "CREATE INDEX unexpected_idx ON x(y)" }] }));
  assert.throws(() => validateInitialProductionSnapshot({ ...snapshot, tables: snapshot.tables.map(t => t.name === "aston_engineering_tasks" ? { ...t, sql: t.sql.replace("title TEXT", "title BLOB") } : t) }));
});

test("catalog SQL normalization ignores formatting only", () => {
  assert.equal(normalizeCatalogSql("CREATE TABLE X (id TEXT)"), normalizeCatalogSql("create table x(id text)"));
  assert.notEqual(normalizeCatalogSql("CREATE TABLE X (id TEXT)"), normalizeCatalogSql("CREATE TABLE X (id BLOB)"));
});

test("ledger requires the exact three versions and pinned checksums", () => {
  const rows = checksums.map((checksum, i) => ({ version: String(i + 1).padStart(4, "0"), checksum }));
  assert.equal(validateMigrationLedger(rows, checksums), true);
  assert.throws(() => validateMigrationLedger(rows.slice(0, 2), checksums));
  assert.throws(() => validateMigrationLedger(rows.map((row, i) => i === 1 ? { ...row, checksum: "bad" } : row), checksums));
});

test("final inventory requires 42 application tables and 41 indexes", () => {
  const tables = Array.from({ length: 42 }, (_, i) => ({ name: "app_" + i }));
  const indexes = Array.from({ length: 41 }, (_, i) => ({ name: "idx_" + i }));
  const ledgerRows = checksums.map((checksum, i) => ({ version: String(i + 1).padStart(4, "0"), checksum }));
  assert.equal(validateFinalInventory({ tables, indexes, ledgerRows, expectedChecksums: checksums }), true);
  assert.throws(() => validateFinalInventory({ tables: tables.slice(1), indexes, ledgerRows, expectedChecksums: checksums }));
  assert.throws(() => validateFinalInventory({ tables, indexes: indexes.slice(1), ledgerRows, expectedChecksums: checksums }));
});
