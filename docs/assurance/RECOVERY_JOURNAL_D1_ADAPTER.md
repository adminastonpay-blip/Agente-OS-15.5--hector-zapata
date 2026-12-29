# Recovery JOURNAL — D1 authoritative persistence

## Decision and scope
D1 (the existing DB / sos-db binding) is authoritative for Recovery workflow result records. R2 is not used by this adapter and remains outside this change. Any future R2 archive is additive and must never be required for a successful D1 write.

This change is additive. It does not modify wrangler.toml, provision bindings, run migrations against Cloudflare, deploy a Worker, alter secrets, or activate remediation.

## Record contract
- Primary idempotency key: Cloudflare Workflow instance ID (workflow_id).
- Tenant boundary: tenant_id is persisted and checked on retries.
- Stable timestamp: created_at comes from the accepted mission payload, so a workflow retry cannot create a different digest solely because wall-clock time advanced.
- Integrity: SHA-256 over canonical JSON for the complete record.
- Retry semantics: identical retries succeed; reuse of a workflow ID with different content fails closed.
- Sensitive-data boundary: mission_token and untrusted created_by are excluded. Only verified subject and tenant are retained with safe mission fields, diagnostic, hypothesis, approval record, and remediation status.
- Failure semantics: missing D1, failed insert, missing read-after-write, or digest/tenant mismatch throws. The Workflow cannot return journaled=true.

## Schema rollout gate
migrations-production/0004_recovery_workflow_journal.sql is an additive migration artifact. It has NOT been applied to any Cloudflare database and is intentionally not added to the currently pinned three-migration production runner. The existing production execution gate and its checksum pins remain unchanged. A separate reviewed migration release must register and rehearse 0004 before any database application. Before production rollout:
1. inspect the current sos-db schema and backup/export state;
2. rehearse this exact migration against a disposable D1 database;
3. verify table/indexes, tenant-scoped reads, retry/collision behavior, and restore procedure;
4. obtain separate explicit authorization to apply the migration and deploy the Worker.

## Evidence boundary
Local SQLite tests validate SQL shape and adapter behavior only. They do not prove Cloudflare D1 availability, production schema state, live Workflow execution, KMS custody, or end-to-end production Recovery.


## Validation update — 2026-12-29
- Dedicated GitHub Actions run: [52413752043](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52413752043) — SUCCESS.
- Verified steps: locked dependency installation, `npm run test:recovery-journal-d1`, and `npm run check`.
- Test environment: GitHub-hosted runner, Node.js 22, local SQLite test database. This is automated local-contract evidence, not a live Cloudflare D1 integration.
- The dedicated workflow is branch-scoped to `assurance/recovery-journal-d1-adapter`; it does not deploy or access Cloudflare resources.

## D1 rehearsal environment status
- A read-only Cloudflare D1 inventory did not find a database named `aston-d1-rehearsal`.
- The existing database named `aston-d1-restore-drill-20261215` contains 42 application tables; it is not a disposable empty rehearsal database and will not be modified.
- Therefore the Cloudflare D1 migration rehearsal remains NOT RUN. A disposable rehearsal database must be explicitly identified or separately authorized before applying migration 0004.


## Cloudflare D1 rehearsal evidence — 2026-12-29

**Isolated rehearsal database created with owner authorization**
- Name: `aston-d1-rehearsal`
- Database UUID: `9c6bc8bf-e6a4-4a16-a604-c32eb8e099b8`
- Region observed: `ENAM` (query served via `MIA`)
- Read replication: disabled
- This is a newly created, dedicated rehearsal database. No Worker binding or deployment was changed; no production database was modified.

**Migration 0004 rehearsal**
- Applied the exact additive DDL from `migrations-production/0004_recovery_workflow_journal.sql`.
- D1 API returned success for table creation and both indexes.
- Verified table exists with 11 columns; `workflow_id` is the primary key.
- Verified indexes `idx_recovery_journal_tenant_created` and `idx_recovery_journal_tenant_mission`.
- Initial row count was zero.

**Live D1 SQL contract checks**
- Synthetic test row insert succeeded.
- Repeating the same `workflow_id` with `ON CONFLICT DO NOTHING` produced zero additional changes; read-back retained the original row.
- A conflicting insert with the same `workflow_id` but different tenant/content did not overwrite the original row. The application adapter's subsequent hash/tenant conflict rejection remains covered by local automated tests; direct SQL alone does not execute that adapter logic.
- Tenant-filtered query returned one row for the synthetic owner tenant and zero for a different tenant.
- Invalid digest length was rejected by the database CHECK constraint (`length(record_sha256) = 64`).
- All synthetic rows were deleted after the checks; final row count is zero.

**Scope and remaining gates**
- This establishes a live Cloudflare D1 schema and SQL behavior rehearsal, not a Worker-to-D1 integration or production Recovery end-to-end.
- No production migration, production binding, secret, queue activation, Worker deployment, or R2 operation occurred.
- Before any rollout, still require review of the adapter/workflow integration, migration-runner registration strategy, backup/restore rehearsal, and separately authorized production rollout.
