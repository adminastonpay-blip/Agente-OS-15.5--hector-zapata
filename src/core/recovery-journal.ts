export interface RecoveryJournalRecord {
  tenantId: string;
  missionId: string;
  authorizedSubject: string;
  mission: {
    id: string; origin: string; pool_id: string; error_code: number;
    severity: "low" | "medium" | "high" | "critical"; created_at: number;
  };
  diagnostic: unknown;
  hypothesis: unknown;
  approval: { approved: boolean; operator: string };
  remediationStatus: string;
  createdAt: number;
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return "{" + entries.map(([key, item]) => JSON.stringify(key) + ":" + stableJson(item)).join(",") + "}";
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** D1 is authoritative. Identical workflow retries are idempotent; content conflicts fail closed. */
export async function persistRecoveryJournal(
  db: D1Database | undefined,
  workflowId: string,
  record: RecoveryJournalRecord,
): Promise<{ persisted: true; idempotent: boolean; recordSha256: string }> {
  if (!db) throw new Error("recovery_journal_d1_unavailable");
  if (typeof workflowId !== "string" || !workflowId.trim() || workflowId.length > 128) {
    throw new Error("recovery_journal_workflow_id_invalid");
  }
  if (!record.tenantId?.trim() || !record.authorizedSubject?.trim() ||
      !record.missionId?.trim() || !Number.isSafeInteger(record.createdAt) || record.createdAt < 0) {
    throw new Error("recovery_journal_identity_or_timestamp_invalid");
  }
  if (!record.mission || record.mission.id !== record.missionId ||
      !Number.isSafeInteger(record.mission.error_code) ||
      !Number.isSafeInteger(record.mission.created_at) || record.mission.created_at < 0 ||
      !["low", "medium", "high", "critical"].includes(record.mission.severity)) {
    throw new Error("recovery_journal_mission_invalid");
  }

  const recordSha256 = await sha256Hex(stableJson(record));
  const insert = await db.prepare(
    "INSERT INTO recovery_workflow_journal (workflow_id, tenant_id, mission_id, authorized_subject, mission_json, diagnostic_json, hypothesis_json, approval_json, remediation_status, created_at, record_sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(workflow_id) DO NOTHING"
  ).bind(
    workflowId, record.tenantId, record.missionId, record.authorizedSubject,
    stableJson(record.mission), stableJson(record.diagnostic), stableJson(record.hypothesis),
    stableJson(record.approval), record.remediationStatus, record.createdAt, recordSha256,
  ).run();

  if (!insert.success) throw new Error("recovery_journal_d1_insert_failed");
  const existing = await db.prepare(
    "SELECT tenant_id, record_sha256 FROM recovery_workflow_journal WHERE workflow_id = ? LIMIT 1"
  ).bind(workflowId).first<{ tenant_id: string; record_sha256: string }>();

  if (!existing) throw new Error("recovery_journal_d1_read_after_write_failed");
  if (existing.tenant_id !== record.tenantId || existing.record_sha256 !== recordSha256) {
    throw new Error("recovery_journal_idempotency_conflict");
  }
  return {
    persisted: true,
    idempotent: (insert.meta?.changes ?? 0) === 0,
    recordSha256,
  };
}
