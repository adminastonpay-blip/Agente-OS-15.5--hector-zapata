import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { persistRecoveryJournal } from "../src/core/recovery-journal.ts";

function makeD1() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations-production/0004_recovery_workflow_journal.sql", import.meta.url), "utf8"));
  return {
    prepare(sql: string) {
      let values: unknown[] = [];
      return {
        bind(...args: unknown[]) { values = args; return this; },
        async run() {
          const result = db.prepare(sql).run(...values as any[]);
          return { success: true, meta: { changes: Number(result.changes) } };
        },
        async first<T>() {
          return (db.prepare(sql).get(...values as any[]) as T | undefined) ?? null;
        },
      };
    },
    close() { db.close(); },
  } as any;
}

const record = {
  tenantId: "tenant-alpha", missionId: "mission-001", authorizedSubject: "operator-01",
  mission: { id: "mission-001", origin: "https://service.example.test/health", pool_id: "pool-a",
    error_code: 503, severity: "high" as const, created_at: 1766400000000 },
  diagnostic: { reachable: false, status: 503, latency_ms: 20 },
  hypothesis: { text: "upstream unavailable", confidence: 0.8, action: "none" },
  approval: { approved: false, operator: "timeout-escalation" },
  remediationStatus: "not_approved", createdAt: 1766400000100,
};

test("Recovery JOURNAL persists a D1 record with an integrity digest", async () => {
  const db = makeD1();
  try {
    const result = await persistRecoveryJournal(db, "workflow-001", record);
    assert.equal(result.persisted, true);
    assert.equal(result.idempotent, false);
    assert.match(result.recordSha256, /^[a-f0-9]{64}$/);
  } finally { db.close(); }
});

test("identical workflow retries are idempotent", async () => {
  const db = makeD1();
  try {
    const first = await persistRecoveryJournal(db, "workflow-001", record);
    const second = await persistRecoveryJournal(db, "workflow-001", record);
    assert.equal(second.idempotent, true);
    assert.equal(second.recordSha256, first.recordSha256);
  } finally { db.close(); }
});

test("workflow ID reuse with different content fails closed", async () => {
  const db = makeD1();
  try {
    await persistRecoveryJournal(db, "workflow-001", record);
    await assert.rejects(persistRecoveryJournal(db, "workflow-001",
      { ...record, remediationStatus: "approved" }), /recovery_journal_idempotency_conflict/);
  } finally { db.close(); }
});

test("workflow ID cannot be reused across tenants", async () => {
  const db = makeD1();
  try {
    await persistRecoveryJournal(db, "workflow-001", record);
    await assert.rejects(persistRecoveryJournal(db, "workflow-001",
      { ...record, tenantId: "tenant-beta" }), /recovery_journal_idempotency_conflict/);
  } finally { db.close(); }
});

test("missing D1 fails closed", async () => {
  await assert.rejects(persistRecoveryJournal(undefined, "workflow-001", record),
    /recovery_journal_d1_unavailable/);
});

test("migration is additive and includes tenant-scoped indexes", () => {
  const sql = readFileSync(new URL("../migrations-production/0004_recovery_workflow_journal.sql", import.meta.url), "utf8");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS recovery_workflow_journal/);
  assert.match(sql, /workflow_id TEXT PRIMARY KEY/);
  assert.match(sql, /idx_recovery_journal_tenant_created/);
  assert.match(sql, /idx_recovery_journal_tenant_mission/);
  assert.doesNotMatch(sql, /DROP TABLE|ALTER TABLE .* DROP/i);
});


test("database insert failure is propagated and never reported as persisted", async () => {
  const db = {
    prepare() {
      return {
        bind() { return this; },
        async run() { return { success: false, meta: { changes: 0 } }; },
      };
    },
  } as any;
  await assert.rejects(persistRecoveryJournal(db, "workflow-fail", record),
    /recovery_journal_d1_insert_failed/);
});

test("missing read-after-write result fails closed", async () => {
  const db = {
    prepare(sql: string) {
      return {
        bind() { return this; },
        async run() { return { success: true, meta: { changes: 1 } }; },
        async first<T>() { return null as T | null; },
      };
    },
  } as any;
  await assert.rejects(persistRecoveryJournal(db, "workflow-no-readback", record),
    /recovery_journal_d1_read_after_write_failed/);
});

test("D1 transport and SQL exceptions propagate without success", async () => {
  const db = {
    prepare() {
      return {
        bind() { return this; },
        async run() { throw new Error("synthetic_d1_transport_failure"); },
      };
    },
  } as any;
  await assert.rejects(persistRecoveryJournal(db, "workflow-transport-fail", record),
    /synthetic_d1_transport_failure/);
});

test("canonical digest is stable when nested object key order changes", async () => {
  const db = makeD1();
  try {
    const reordered = {
      ...record,
      diagnostic: { latency_ms: 20, status: 503, reachable: false },
      hypothesis: { action: "none", confidence: 0.8, text: "upstream unavailable" },
    };
    const first = await persistRecoveryJournal(db, "workflow-canonical", record);
    const second = await persistRecoveryJournal(db, "workflow-canonical", reordered);
    assert.equal(second.idempotent, true);
    assert.equal(second.recordSha256, first.recordSha256);
  } finally { db.close(); }
});

test("invalid workflow and tenant identity inputs fail before any D1 query", async () => {
  let prepared = false;
  const db = {
    prepare() { prepared = true; throw new Error("unexpected_d1_query"); },
  } as any;
  await assert.rejects(persistRecoveryJournal(db, " ", record),
    /recovery_journal_workflow_id_invalid/);
  await assert.rejects(persistRecoveryJournal(db, "workflow-invalid-tenant",
    { ...record, tenantId: " " }), /recovery_journal_identity_or_timestamp_invalid/);
  assert.equal(prepared, false);
});


test("RecoveryWorkflow wires the journal to the authenticated tenant and Workflow instance", () => {
  const source = readFileSync(new URL("../src/workflows/recovery.ts", import.meta.url), "utf8");
  assert.match(source, /persistRecoveryJournal\(this\.env\.DB,\s*event\.instanceId/);
  assert.match(source, /tenantId:\s*missionClaims\.tenantId/);
  assert.match(source, /authorizedSubject:\s*missionClaims\.sub/);
  assert.match(source, /missionId:\s*missionClaims\.missionId/);
  assert.match(source, /remediationStatus/);
  assert.doesNotMatch(source, /this\.env\.JOURNAL/);

  const approvalIndex = source.indexOf('"await-operator-approval"');
  const persistIndex = source.indexOf('"persist-journal"');
  assert.ok(approvalIndex >= 0 && persistIndex > approvalIndex,
    "journal persistence must remain after the operator approval decision");
});
