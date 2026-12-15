-- ASTON OS 15.5 production D1 migration 0002
-- Runtime D1 tables inventoried from main at base commit 5141323.
-- Includes decision_certificates and agent_passports, plus five durable
-- certificate workflow tables. risk_envelopes is a legacy read-only fallback.
-- agent_passports has tenant-scoped identity to prevent cross-tenant replacement.
CREATE TABLE IF NOT EXISTS economy_ledger (id TEXT PRIMARY KEY, tenant TEXT, payload TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS decision_ledger (id TEXT PRIMARY KEY, tenant TEXT, payload TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS risk_envelopes_v2 (tenant TEXT NOT NULL, agent_id TEXT NOT NULL, payload TEXT NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY (tenant, agent_id));
CREATE TABLE IF NOT EXISTS risk_envelopes (agent_id TEXT PRIMARY KEY, tenant TEXT, payload TEXT);
CREATE TABLE IF NOT EXISTS risk_assessments (id TEXT PRIMARY KEY, tenant TEXT, agent_id TEXT, payload TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS code_certs (id TEXT PRIMARY KEY, tenant TEXT, payload TEXT, status TEXT, ts INTEGER);
CREATE TABLE IF NOT EXISTS decision_packages (id TEXT PRIMARY KEY, tenant TEXT, package_hash TEXT, payload TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS decision_certificates (id TEXT PRIMARY KEY, tenant TEXT, replay_key TEXT, payload TEXT, issued_at INTEGER);
CREATE TABLE IF NOT EXISTS agent_passports (agent_id TEXT NOT NULL, tenant TEXT NOT NULL, payload TEXT NOT NULL, trust_score INTEGER, updated_at INTEGER NOT NULL, PRIMARY KEY (tenant, agent_id));
CREATE TABLE IF NOT EXISTS micro_tools (id TEXT PRIMARY KEY, tenant TEXT, payload TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS defense_incidents (id TEXT PRIMARY KEY, tenant TEXT, payload TEXT, severity TEXT, status TEXT, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS risk_policies (id TEXT PRIMARY KEY, tenant TEXT, payload TEXT, issued_at INTEGER);
CREATE TABLE IF NOT EXISTS agent_constitutions (id TEXT PRIMARY KEY, tenant TEXT, payload TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS decision_certificate_issuance (decision_id TEXT PRIMARY KEY, tenant TEXT NOT NULL, replay_key TEXT NOT NULL, request_digest TEXT NOT NULL, certificate_digest TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('ARCHIVE_PENDING','ISSUED','ISSUANCE_DENIED','QUARANTINED')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (tenant, replay_key));
CREATE TABLE IF NOT EXISTS decision_certificate_outbox (outbox_id TEXT PRIMARY KEY, decision_id TEXT NOT NULL, tenant TEXT NOT NULL, object_key TEXT NOT NULL, certificate_digest TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('PENDING','DELIVERED','QUARANTINED')), attempts INTEGER NOT NULL DEFAULT 0, last_error_code TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (tenant, decision_id));
CREATE TABLE IF NOT EXISTS durable_decision_packages (package_id TEXT PRIMARY KEY, tenant TEXT NOT NULL, decision_id TEXT NOT NULL, package_hash TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('ARCHIVE_PENDING','ISSUED','QUARANTINED')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (tenant, decision_id));
CREATE TABLE IF NOT EXISTS decision_certificate_reservations (reservation_id TEXT PRIMARY KEY, tenant TEXT NOT NULL, replay_key TEXT NOT NULL, request_digest TEXT NOT NULL, decision_id TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('SIGNING','ARCHIVE_PENDING','ISSUED','QUARANTINED')), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (tenant, replay_key));
CREATE TABLE IF NOT EXISTS decision_certificate_reservation_events (event_id TEXT PRIMARY KEY, tenant TEXT NOT NULL, decision_id TEXT NOT NULL, reservation_id TEXT NOT NULL, event_type TEXT NOT NULL CHECK (event_type IN ('SIGNING_QUARANTINED')), actor TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE (tenant, decision_id, event_type));
