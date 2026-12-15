# ASTON OS 15.5 — D1 production migration execution runbook

**Status:** preparation only — NOT AUTHORIZED FOR PRODUCTION EXECUTION  
**Target:** Cloudflare D1 production database `db1` / `sos-db` (ID `04ef0fcc-cf13-494c-8752-a300d6e6fe90`)  
**Protected staging:** `aston-rag-staging-db` (ID `457d72d6-388b-4dad-bdd0-b32d3e905e00`)  
**Migration source:** `migrations-production/0001_*.sql`, `0002_*.sql`, `0003_*.sql`  
**Code baseline:** main after PR #322 merge

## 1. Non-negotiable boundary

This runbook does not authorize, perform, or imply:
- applying SQL to production or staging;
- changing the Worker `DB` binding, Worker configuration, secrets, queues, or deployment;
- deploying the Worker or changing traffic;
- deleting, renaming, rebuilding, or replacing any database or table.

The current `scripts/apply-d1-production-migrations.mjs` is deliberately restricted to the disposable database name `aston-d1-rehearsal`. Do not weaken or bypass that guard to target production. A production-capable execution path, if later approved, must be a separately reviewed change with explicit target-ID validation and an independent approval gate.

## 2. Known baseline — read-only evidence

Last read-only catalog inspection reported:
- Production `db1`: `aston_engineering_audit`, `aston_engineering_tasks`, and Cloudflare internal `_cf_KV`.
- Staging `aston-rag-staging-db`: the 21 canonical application tables and `_cf_KV`.
- Production and staging have distinct D1 IDs.

Expected production application catalog after successful additive reconciliation:
- 2 existing Engineering tables preserved unchanged;
- 21 canonical governance tables;
- 18 runtime-consumer tables;
- 1 `schema_migrations` ledger;
- total: 42 application tables, plus Cloudflare internal `_cf_KV`.

This is an expected target, not a claim that production has been migrated. Re-read both catalogs immediately before any future execution; if either differs from the approved baseline, STOP and reconcile the difference first.

## 3. Mandatory pre-execution gates

All gates must be evidenced and approved before any production write:

1. **Change authorization:** obtain explicit approval naming the exact production D1 ID, the exact migration versions, and the permitted execution window. General approval to continue ASTON work is insufficient.
2. **Source pinning:** record the exact main commit and SHA-256 checksums of all three SQL files. The files must match the reviewed PR #322 content; any edit requires a new review.
3. **Backup, restore, and rollback:** a disposable logical export/import rehearsal passed on 2026-12-15 for a one-table synthetic fixture. Evidence: `docs/production/ASTON_D1_BACKUP_RESTORE_REHEARSAL_2026-12-15.md`. This proves the logical export/import path for that fixture only; it does not prove a complete production backup or a production rollback. A populated-disposable rollback/recovery rehearsal was completed on 2026-12-15 using `aston-d1-full-rollback-rehearsal` (UUID `f2034acc-43bd-469f-b4d7-5b10cb419839`), applying all three migrations, seeding synthetic fixtures, capturing a Time Travel bookmark, injecting a controlled schema/data fault, restoring, and verifying selected schema/data invariants. Evidence: `docs/production/ASTON_D1_FULL_ROLLBACK_REHEARSAL_2026-12-15.md`. This closes the disposable populated-DB recovery rehearsal gate only. It does not prove a complete production backup, exact 40/40 ordered-column contracts, the two Engineering table schemas, or production recovery semantics/data-loss window. Do not infer production rollback readiness from this rehearsal.
4. **Fresh read-only inventory:** verify the target account ID and exact D1 UUID; inspect `sqlite_master`, `PRAGMA table_info` for the two existing Engineering tables, existing indexes, and whether `schema_migrations` already exists. Do not infer target identity from a database display name alone.
5. **Drift check:** compare the live catalog with all 21 canonical and 18 runtime table contracts. Existing tables with missing, extra, reordered, or incompatible columns are a hard STOP; `CREATE TABLE IF NOT EXISTS` does not repair an existing table.
6. **Data and tenant safety:** record row counts for existing application tables; confirm migration SQL contains no data rewrite, tenant backfill, or destructive DDL. Preserve both Engineering tables and all their rows.
7. **Execution path review:** the rehearsal-only runner cannot be used for production. A separately reviewed production runner must enforce exact account + D1 UUID allowlisting, require an explicit production flag, verify checksums, fail closed on schema drift, and refuse staging/rehearsal IDs.
8. **Operational readiness:** define an operator, observer, stop conditions, time window, and a recovery owner. No Worker deployment or binding change is part of this migration.

## 4. Approved SQL sequence — design only

The intended order is:

1. `0001_canonical_governance_schema.sql` — creates `schema_migrations` and the 21 canonical tables.
2. `0002_runtime_consumer_tables.sql` — creates the 18 runtime-consumer tables, including `decision_certificates` and `agent_passports`.
3. `0003_indexes_and_constraints.sql` — creates the 39 explicit indexes.

The DDL is additive and uses `IF NOT EXISTS`. The ledger records version, SHA-256 checksum, and application timestamp. A matching version/checksum is a skip; a checksum mismatch is a hard stop. After each migration, verify exact table-column contracts before recording that version as applied.

**No SQL is to be run against production or staging as part of this runbook preparation.**

## 5. Stop conditions

Stop immediately and do not proceed to the next migration if:
- account ID or D1 UUID does not match the explicitly approved target;
- complete backup and recovery/rollback evidence is missing or invalid;
- source commit or checksum differs from the reviewed version;
- any pre-existing table or index has unexpected structure;
- any table contract, constraint, index, or ledger verification fails;
- a query returns an unexpected result, the connection is ambiguous, or the tool reports an error;
- a production/staging/rehearsal ID appears in the wrong target configuration;
- any request would require a Worker deployment, binding change, secret change, or data rewrite.

Do not attempt ad-hoc repair, DROP/ALTER, or import a logical SQL dump into a partially migrated live database as an improvised rollback. Capture evidence and return to review.

## 6. Post-execution acceptance criteria — future use only

A future, separately authorized production run can be marked complete only when:
- ledger contains exactly versions `0001`, `0002`, `0003` with the reviewed checksums;
- all 21 canonical and 18 runtime table contracts match exactly;
- both Engineering tables and their pre-run row counts/columns are preserved;
- expected application table count is 42 (excluding `_cf_KV`);
- all 39 explicit indexes exist with expected definitions;
- tenant-scoped representative reads/writes and constraints pass using controlled test fixtures that are removed without touching pre-existing data;
- no unexpected data changes are detected;
- a second runner invocation skips matching migrations and verifies schema without duplicating objects;
- no Worker deployment or binding change occurred.

## 7. Current disposition

**Production migration: NOT RUN.**  
**Staging migration: NOT RUN.**  
**Worker deployment: NOT RUN.**  
**Logical backup/restore rehearsal:** PASS for the synthetic fixture only.  
**Cloudflare-hosted populated-disposable rollback/recovery rehearsal:** PASS for the tested 40 migration-created tables and selected synthetic fixtures; limitations are recorded in `ASTON_D1_FULL_ROLLBACK_REHEARSAL_2026-12-15.md`.  
**Production backup/restore assurance:** OPEN — no complete production backup or production restore was performed.  
**Exact schema-contract verification:** OPEN — 40/40 ordered-column checks and the two existing Engineering table contracts remain unverified.  
**Read-only inventory captured:** ASTON_D1_READ_ONLY_SCHEMA_INVENTORY_2026-12-15.md records the two existing Engineering table definitions, indexes, row counts, and the 21-table staging catalog. **Next task:** complete exact ordered-column verification for all canonical/runtime contracts against migration SQL and source consumers, then design/review a separate production-specific execution gate. Do not apply migrations until every gate above and the explicit production authorization in section 3.1 are satisfied.
