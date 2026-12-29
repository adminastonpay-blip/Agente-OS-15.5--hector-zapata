/**
 * Tenant-scoped, idempotent Recovery Journal persistence for Cloudflare D1.
 * No fallback, signing, execution, or cross-tenant disclosure is implemented here.
 */
import { canonicalJson, sha256Hex } from "../provenance/hash";

export interface RecoveryJournalD1Record {
  workflow_instance_id: string;
  tenant_id: string;
  mission_id: string;
  payload_digest: string;
  payload_json: string;
  created_at: string;
}

export interface RecoveryJournalD1Input {
  workflow_instance_id: string;
  tenant_id: string;
  mission_id: string;
  created_at: string;
  payload: Record<string, unknown>;
}

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const DIGEST = /^[a-f0-9]{64}$/;

function validateInput(input: RecoveryJournalD1Input): void {
  if (!input || !ID.test(input.workflow_instance_id) ||
      !ID.test(input.tenant_id) || !ID.test(input.mission_id) ||
      typeof input.created_at !== "string" || !Number.isFinite(Date.parse(input.created_at)) ||
      !input.payload || typeof input.payload !== "object" || Array.isArray(input.payload) ||
      input.payload.tenant !== input.tenant_id) {
    throw new TypeError("recovery_journal_identity_or_payload_invalid");
  }
}

function asRecord(value: unknown): RecoveryJournalD1Record | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.workflow_instance_id !== "string" ||
      typeof row.tenant_id !== "string" ||
      typeof row.mission_id !== "string" ||
      typeof row.payload_digest !== "string" || !DIGEST.test(row.payload_digest) ||
      typeof row.payload_json !== "string" ||
      typeof row.created_at !== "string") return null;
  return row as unknown as RecoveryJournalD1Record;
}

/**
 * Insert-once by Workflow instance ID. A retry with identical canonical content
 * returns the original row; tenant or content collisions fail closed.
 */
export async function persistRecoveryJournalD1(
  db: D1Database,
  input: RecoveryJournalD1Input,
): Promise<RecoveryJournalD1Record> {
  validateInput(input);
  const payloadJson = canonicalJson(input.payload);
  const payloadDigest = await sha256Hex(payloadJson);
  const createdAt = new Date(input.created_at).toISOString();

  await db.prepare(
    "INSERT OR IGNORE INTO recovery_workflow_journal " +
    "(workflow_instance_id, tenant_id, mission_id, payload_digest, payload_json, created_at) " +
    "VALUES (?, ?, ?, ?, ?, ?)",
  ).bind(
    input.workflow_instance_id,
    input.tenant_id,
    input.mission_id,
    payloadDigest,
    payloadJson,
    createdAt,
  ).run();

  // Read by globally unique Workflow instance ID to detect cross-tenant collisions.
  const row = asRecord(await db.prepare(
    "SELECT workflow_instance_id, tenant_id, mission_id, payload_digest, payload_json, created_at " +
    "FROM recovery_workflow_journal WHERE workflow_instance_id = ? LIMIT 1",
  ).bind(input.workflow_instance_id).first());
  if (!row) throw new Error("recovery_journal_read_after_write_missing");
  if (row.tenant_id !== input.tenant_id) {
    throw new Error("recovery_journal_workflow_instance_tenant_conflict");
  }
  if (row.mission_id !== input.mission_id || row.payload_digest !== payloadDigest ||
      row.payload_json !== payloadJson) {
    throw new Error("recovery_journal_idempotency_conflict");
  }
  return row;
}

/** Tenant-scoped read. A foreign tenant receives the same null result as a missing row. */
export async function readRecoveryJournalD1(
  db: D1Database,
  workflowInstanceId: string,
  tenantId: string,
): Promise<RecoveryJournalD1Record | null> {
  if (!ID.test(workflowInstanceId) || !ID.test(tenantId)) {
    throw new TypeError("recovery_journal_lookup_identity_invalid");
  }
  const row = asRecord(await db.prepare(
    "SELECT workflow_instance_id, tenant_id, mission_id, payload_digest, payload_json, created_at " +
    "FROM recovery_workflow_journal WHERE workflow_instance_id = ? AND tenant_id = ? LIMIT 1",
  ).bind(workflowInstanceId, tenantId).first());
  if (!row) return null;
  if (await sha256Hex(row.payload_json) !== row.payload_digest) {
    throw new Error("recovery_journal_payload_digest_mismatch");
  }
  return row;
}
