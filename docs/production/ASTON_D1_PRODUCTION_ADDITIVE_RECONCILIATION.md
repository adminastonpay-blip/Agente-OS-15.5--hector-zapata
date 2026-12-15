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

The inventory covers the 23 application source modules found by repository search for `DB.prepare`, including `src/etl.ts`; D1 access in `src/do/supervisor.ts` and `src/do/simulation.ts` is included. SQLite tables owned by Durable Objects (`snap`, `deltas`, `history`, `journal`, `hypothesis`, `pending_approvals`, `execution_log`, `audit_events`, `audit_anchor_state`, `audit_claims`, `request_rate_windows`, `audit_rate_windows`, `aupc_registry_events`, `aupc_receipts`, and `consumed_mission_jti`) are explicitly excluded from D1 migrations.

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

## Remote disposable D1 rehearsal — executed 2026-12-15

**Database:** `aston-d1-rehearsal`  
**D1 ID:** `b1f3aa36-4360-4b37-b2f7-9034beff2812`  
**Created:** `2026-12-15T10:01:15.065Z`  
**Region:** ENAM  
**Replication:** disabled

The database was confirmed by exact name and UUID before use. Its ID is distinct from production `sos-db` / `db1` (`04ef0fcc-cf13-494c-8752-a300d6e6fe90`) and staging `aston-rag-staging-db` (`457d72d6-388b-4dad-bdd0-b32d3e905e00`). No query was sent to either protected database.

A production-like fixture created only the two known Engineering tables, empty and with their inspected columns. Then each migration file was applied in order through the Cloudflare D1 SQL API. All three files were applied again; every DDL statement completed successfully on the second pass.

| Version | SHA-256 checksum | Recorded applied_at (UTC) |
|---|---|---|
| 0001 | `50b2c0d33b4b9daeea137224352e02b4c94bd1f88b790b0404d4f01bb069dcb7` | 2026-12-15 10:02:46.704 |
| 0002 | `a0734d9e863879ca76ed21d95d2172b10d7d723701f480c17a7fa050ab34e2e6` | 2026-12-15 10:02:47.479 |
| 0003 | `58b885ef59d9f77f7775be4df0f32da78653da63c11f82fb9c07bdb4d04c41c3` | 2026-12-15 10:02:48.217 |

### Results

- Catalog: **43 tables total**, consisting of 42 application tables plus Cloudflare internal `_cf_KV`.
- Application table composition: 2 preserved Engineering fixture tables + 21 canonical + 18 runtime + 1 `schema_migrations`.
- Explicit indexes: **39** (21 canonical + 18 runtime); no duplicate indexes appeared after the second DDL application.
- Column contract: `PRAGMA table_info` checked all 42 application tables; **zero column mismatches**.
- Canonical consumer contracts: **21/21** representative INSERTs passed.
- Runtime consumer contracts: all **18/18** runtime tables accepted representative INSERTs; SELECT paths were exercised for the critical certificate, passport and risk-envelope stores.
- Tenant isolation: same `agent_id` stored for two tenants in `agent_passports` and `risk_envelopes_v2`; tenant-scoped reads returned only the matching row. `decision_certificates` returned the correct tenant-scoped records.
- Constraints: invalid durable certificate status, invalid approval auth method, invalid outbox status, and invalid reservation event type were all rejected by SQLite CHECK constraints.
- Existing Engineering tables remained present with the expected columns and zero fixture rows; no existing table was dropped or rewritten.
- Reapplying all three DDL files succeeded. Catalog stayed at 43 total tables / 39 explicit indexes. `schema_migrations` remained exactly three rows with the final file checksums above.
- Migration SQL files contain no references to production or staging database names or IDs.

**Execution note:** the remote rehearsal applied SQL and recorded checksums through the Cloudflare D1 API. The repository runner's checksum/skip logic is included and covered by the local test script; the remote DDL second-pass and final ledger were independently verified. The remote runner itself was not invoked through Wrangler in this session.

### CI status

At PR head `d3fab232a6e16d74936f991a0010a9ab913ddca5`, the Snyk status is **success**. The latest GitHub Actions runs completed with failures: Cloudflare CI `49515910102`, Supply Chain Assurance `49515910666`, Secret Leak Scan `49515909957`, Dependency Vulnerability Audit `49515910047`, RAG Tenant Isolation `49515910026`, Observability `49515910043`, Engineering API CI `49515909981`, staging validation `49515909953` and audit-only staging validation `49515910069`, plus P1 integration workflows `49515909952` and `49515909941`. GitHub returned no job-step/log payloads for these failures, so the causes are **INDETERMINATE**. The base commit had earlier successful Cloudflare CI and assurance runs. A new local-only D1 migration contract test has been wired into Cloudflare CI; the connector does not expose whether the failed job reached that step. The PR remains draft and must not be merged until CI failures are explained and required checks pass.

### Cleanup

The rehearsal D1 `b1f3aa36-4360-4b37-b2f7-9034beff2812` was deleted after evidence capture. A subsequent account D1 listing confirmed that neither the UUID nor the name `aston-d1-rehearsal` remains. The production D1 and staging D1 IDs are both still listed. No other D1 was deleted.
