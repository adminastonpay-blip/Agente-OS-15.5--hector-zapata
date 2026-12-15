# ASTON OS 15.5 — Production D1 additive reconciliation

**Status:** rehearsal/PR only; production and staging are not authorized targets.  
**Base commit:** 51413230771acd6a304cc61aede436786ac2f5d7.  
**Decision:** additive Option A on the existing production D1; no database operation is performed by this PR.

## Inventory closure

The canonical `schema.sql` contains 21 application tables and 21 explicit indexes. The source inventory found 18 additional D1 runtime tables:

- `economy_ledger`, `decision_ledger`
- `risk_envelopes_v2`, legacy read-only `risk_envelopes`, `risk_assessments`, `risk_policies`
- `code_certs`, `agent_passports`, `micro_tools`, `defense_incidents`, `agent_constitutions`
- `decision_packages`, `decision_certificates`
- `decision_certificate_issuance`, `decision_certificate_outbox`, `durable_decision_packages`, `decision_certificate_reservations`, `decision_certificate_reservation_events`

The inventory covers all 22 source modules found by repository search for `DB.prepare`, plus `src/etl.ts`; D1 access in `src/do/supervisor.ts` and `src/do/simulation.ts` is included. SQLite tables owned by Durable Objects (`snap`, `deltas`, `history`, `journal`, `hypothesis`, `pending_approvals`, `execution_log`, `audit_events`, `audit_anchor_state`, `audit_claims`, `request_rate_windows`, `audit_rate_windows`, `aupc_registry_events`, `aupc_receipts`, and `consumed_mission_jti`) are explicitly excluded from D1 migrations.

The migration target therefore contains 21 canonical + 18 runtime tables + `schema_migrations`. On the known production-like catalog, the two pre-existing Engineering tables remain untouched: expected total **42 application tables** after migration (2 preserved + 21 canonical + 18 runtime + 1 ledger), excluding Cloudflare internal tables. The earlier 23-table figure was the minimum before the dynamic consumer inventory was closed; it is superseded by this complete inventory.

## Files

1. `0001_canonical_governance_schema.sql`: creates the migration ledger and 21 canonical tables.
2. `0002_runtime_consumer_tables.sql`: creates the 18 additional runtime tables.
3. `0003_indexes_and_constraints.sql`: creates 39 explicit indexes (21 canonical + 18 runtime). Table-level CHECK/UNIQUE/PRIMARY KEY constraints are defined with their tables.

All DDL uses `IF NOT EXISTS`. There are no DROP, RENAME, destructive ALTER, or data rewrite statements.

## Migration ledger and double-run behavior

`schema_migrations(version TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at INTEGER NOT NULL)` records each SQL file's four-digit version, SHA-256 of its exact UTF-8 bytes, and Unix-millisecond application timestamp.

Use `scripts/apply-d1-production-migrations.mjs` in order:
- If a version is absent, apply its SQL file, then insert the checksum and timestamp.
- If the version exists with the same checksum, skip it (safe second run).
- If the version exists with a different checksum, stop and require a new version; never rewrite history.
- If execution stops after DDL but before ledger insertion, re-running is safe because all DDL is idempotent; the runner completes the ledger record.
- The remote runner is hard-restricted to database name `aston-d1-rehearsal` and rejects configs containing the production or staging IDs/names. It cannot apply to production or staging.

## Rehearsal checks

`scripts/test-d1-production-migration-contract.mjs` performs a local isolated D1 rehearsal: production-like two-table fixture, three migrations twice, ledger checksum skip checks, complete table/index counts, column inventory, tenant-isolation fixtures for passports/risk/certificates, CHECK-constraint rejection, and preservation of both Engineering tables.

Remote disposable rehearsal evidence is appended after the dedicated Cloudflare D1 `aston-d1-rehearsal` is created, verified by ID, migrated, queried after both passes, and deleted. No production or staging binding/configuration is referenced by the rehearsal config.
