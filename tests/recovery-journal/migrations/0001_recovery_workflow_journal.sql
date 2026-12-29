CREATE TABLE IF NOT EXISTS recovery_workflow_journal (
  workflow_instance_id TEXT PRIMARY KEY NOT NULL,
  tenant_id TEXT NOT NULL,
  mission_id TEXT NOT NULL,
  payload_digest TEXT NOT NULL CHECK (length(payload_digest) = 64),
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recovery_workflow_journal_tenant_created
  ON recovery_workflow_journal (tenant_id, created_at DESC);
