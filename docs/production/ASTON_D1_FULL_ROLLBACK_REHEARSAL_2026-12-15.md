# ASTON OS 15.5 — Full D1 migration and rollback rehearsal

**Date:** 2026-12-15  
**Status:** disposable rehearsal completed; production execution remains NOT AUTHORIZED  
**Scope:** apply the three production migration files to a disposable D1, seed synthetic records, create a recovery bookmark, inject a controlled schema/data fault, restore to the bookmark, verify selected invariants, and delete the disposable database.

## 1. Safety boundary

The rehearsal used only the disposable Cloudflare D1 database:

- Name: `aston-d1-full-rollback-rehearsal`
- UUID: `f2034acc-43bd-469f-b4d7-5b10cb419839`

The database was deleted after verification. A post-cleanup inventory returned exactly the four pre-existing D1 databases:

- `aston-rag-staging-db` — `457d72d6-388b-4dad-bdd0-b32d3e905e00`
- `aston_vbc_registry` — `84a207d3-a9bc-4408-9ab8-7ecb6daf4212`
- `d1-aston` — `b1d82632-689a-4a5c-9493-ce85144300d1`
- `db1` / production `sos-db` — `04ef0fcc-cf13-494c-8752-a300d6e6fe90`

No production or staging D1 was written to. No Worker, binding, deployment, secret, route, DNS, queue, or other Cloudflare resource was changed.

## 2. Source migrations

The rehearsal applied these files from the repository mainline after PR #323 (merge commit `8bbca1ddc50b33dc93d527a14222c989fd081727`):

1. `migrations-production/0001_canonical_governance_schema.sql`
2. `migrations-production/0002_runtime_consumer_tables.sql`
3. `migrations-production/0003_indexes_and_constraints.sql`

The migration ledger was populated with versions `0001`, `0002`, and `0003`, each carrying its SHA-256 checksum and application timestamp.

## 3. Applied schema and test data

Observed after migration:

- 40 application tables created by the three migration files (21 canonical tables, 18 runtime-consumer tables, and `schema_migrations`).
- 39 explicit indexes from migration `0003`.
- 3 migration ledger entries.

Synthetic fixtures were inserted across canonical governance and runtime-consumer tables, including documents, access policies/decisions, agent plans/actions/approvals, economy and decision ledgers, risk envelopes/assessments, code certificates, decision packages/certificates, agent passports, micro-tools, defense incidents, and durable certificate workflow tables.

Tenant-isolation checks confirmed distinct records for the same agent identity in `agent_passports` and `risk_envelopes_v2` under `tenant-a` and `tenant-b`. A negative insert violating the `agent_plan_approvals.auth_method = 'access'` CHECK constraint was rejected as expected.

## 4. Recovery point and controlled failure

A Cloudflare D1 Time Travel bookmark was captured after the migration and fixture baseline:

```
00000000-00000014-00005142-7ffe3af02f96a6baa912426796bc85bc
```

A controlled failure was then injected into the disposable database:

- added `documents.rehearsal_fault`;
- updated a baseline document with the fault marker;
- inserted a synthetic `fault-doc` row.

A read-only check confirmed the injected column and row before recovery.

## 5. Restore and post-restore observations

The Cloudflare D1 Time Travel restore operation returned success for the captured bookmark. Subsequent read-only checks observed:

- the 40 migration-created application tables remained present;
- the 39 explicit indexes remained present;
- `documents` returned to its baseline column set (the injected `rehearsal_fault` column was absent);
- baseline document fixtures remained and the injected `fault-doc` row was absent;
- the three `schema_migrations` entries remained present;
- representative runtime fixtures were checked against the captured baseline.

**Result:** controlled failure injection and Time Travel recovery passed on this disposable rehearsal database.

Time Travel restore is destructive to changes made after the selected bookmark. This rehearsal demonstrates the operation on a disposable D1 only; it is not permission or a procedure authorization to restore production.

## 6. Limitations and explicit non-claims

This rehearsal is useful evidence, but it does not establish all production acceptance criteria:

1. The two pre-existing production Engineering tables, `aston_engineering_audit` and `aston_engineering_tasks`, were not simulated. The disposable database began empty. Therefore the expected production total of 42 application tables (2 preserved Engineering + 21 canonical + 18 runtime + 1 ledger) remains a target, not a fully reproduced catalog result.
2. Exact ordered-column contract verification across all 40 migration-created tables was not completed. Do not claim a 40/40 exact schema-contract pass from this rehearsal.
3. This is not a complete production backup validation, not a production restore test, and not proof of a production data-loss window.
4. The rehearsal does not authorize running the current rehearsal-only migration runner against production or staging.

## 7. Final disposition

| Item | Result |
|---|---|
| Disposable migration application | PASS |
| Migration ledger versions | 3 present |
| Migration-created application tables | 40 observed |
| Explicit indexes | 39 observed |
| Representative tenant isolation | PASS |
| `agent_plan_approvals` CHECK negative test | Rejected as expected |
| Controlled fault injection | PASS |
| Time Travel restore on disposable D1 | PASS |
| Disposable D1 cleanup | PASS |
| Original D1 inventory after cleanup | 4 databases; unchanged |
| Production migration | NOT RUN |
| Staging migration | NOT RUN |
| Worker deployment / binding change | NOT RUN |

**Production gate remains closed.** Before any production migration, the separate production-specific execution gate, fresh read-only inventory, exact schema-contract review (including the two Engineering tables), source/checksum pinning, and explicit approval naming the production UUID and exact migration versions are still required.
