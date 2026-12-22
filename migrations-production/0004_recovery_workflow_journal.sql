-- Additive Recovery JOURNAL persistence. D1 is authoritative; R2 remains optional archive-only.
CREATE TABLE IF NOT EXISTS recovery_workflow_journal (
  workflow_id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  authorized_subject TEXT NOT NULL,
  mission_json TEXT NOT NULL,
  diagnostic_json TEXT NOT NULL,
  hypothesis_json TEXT NOT NULL,
  approval_json TEXT NOT NULL,
  remediation_status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  record_sha256 TEXT NOT NULL CHECK (length(record_sha256) = 64)
);
CREATE INDEX IF NOT EXISTS idx_recovery_journal_tenant_created
  ON recovery_workflow_journal (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recovery_journal_tenant_mission
  ON recovery_workflow_journal (tenant_id, mission_id);
