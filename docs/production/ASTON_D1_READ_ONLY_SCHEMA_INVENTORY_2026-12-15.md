# ASTON OS 15.5 — D1 read-only schema inventory

**Date:** 2026-12-15  
**Mode:** read-only Cloudflare D1 SQL API queries  
**Account:** 70e8821e0eeeccb401d9ba0b3f4dbfe8  
**Production D1:** db1 / sos-db — 04ef0fcc-cf13-494c-8752-a300d6e6fe90  
**Staging D1:** aston-rag-staging-db — 457d72d6-388b-4dad-bdd0-b32d3e905e00

## 1. Safety and scope

Only SELECT statements against sqlite_master, COUNT(*), and PRAGMA metadata reads were issued. Cloudflare reported changed_db=false and rows_written=0 for the catalog queries. No DDL, DML, migrations, binding changes, or deployments were performed.

## 2. Production catalog observed

Application tables (excluding Cloudflare internal _cf_KV):

- aston_engineering_audit
- aston_engineering_tasks

Both table definitions and their indexes were read from sqlite_master.

### aston_engineering_audit

~~~sql
CREATE TABLE aston_engineering_audit (
  id TEXT PRIMARY KEY,
  tenant TEXT NOT NULL,
  task_id TEXT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
~~~

Observed columns, in order: id TEXT PRIMARY KEY, tenant TEXT NOT NULL, task_id TEXT, actor TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '{}', created_at INTEGER NOT NULL.

Observed indexes:
- idx_aston_eng_audit_tenant_created — (tenant, created_at DESC)
- primary-key autoindex sqlite_autoindex_aston_engineering_audit_1

Read-only row count: **0**.

### aston_engineering_tasks

~~~sql
CREATE TABLE aston_engineering_tasks (
  id TEXT PRIMARY KEY,
  tenant TEXT NOT NULL,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 160),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','progress','done')),
  priority TEXT NOT NULL DEFAULT 'P2' CHECK(priority IN ('P1','P2','P3')),
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
~~~

Observed columns, in order: id TEXT PRIMARY KEY, tenant TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', priority TEXT NOT NULL DEFAULT 'P2', created_by TEXT NOT NULL, updated_by TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, version INTEGER NOT NULL DEFAULT 1. The table definition also contains CHECK constraints on title length, status, and priority as shown above.

Observed indexes:
- idx_aston_eng_tasks_tenant_status_updated — (tenant, status, updated_at DESC)
- primary-key autoindex sqlite_autoindex_aston_engineering_tasks_1

Read-only row count: **0**.

## 3. Staging catalog observed

Staging contains the 21 canonical governance tables:

access_decisions, access_policies, agent_actions, agent_plan_approvals, agent_plans, audit_log, data_contracts, decision_evidence, decision_feedback, decisions, documents, extraction_certificates, lineage_events, links, messages, object_type_versions, object_types, objects, quarantine_objects, simulations, swarm_tasks.

The catalog query also returned SQLite internal sqlite_sequence and autoindexes; those are not counted as application tables. The canonical table definitions and explicit index definitions were returned by sqlite_master; this inventory records the table list and does not claim a complete 21/21 comparison against every application consumer contract.

## 4. Reconciliation interpretation

The read-only catalog agrees with the previously observed baseline:

- Production: 2 existing Engineering application tables.
- Staging: 21 canonical application tables.
- Expected post-reconciliation production target remains 42 application tables: 2 preserved Engineering + 21 canonical + 18 runtime-consumer + 1 schema_migrations.

This target is not current production state. The runtime-consumer table contracts still need exact review against the migration SQL and source consumers. The two Engineering table definitions are now recorded as preservation contracts; they are not to be dropped, renamed, or recreated.

## 5. Remaining gates

1. Compare the two Engineering definitions above against their source-code consumers and ensure migrations do not mutate them.
2. Verify exact ordered-column contracts for all 21 canonical and 18 runtime tables against migration SQL and consumer code.
3. Review index and constraint definitions, including any schema drift, before designing a production-capable runner.
4. Keep production/staging writes prohibited until the exact production UUID, migration versions, execution window, and recovery plan receive explicit approval.

**Disposition:** read-only inventory captured; no production or staging mutation occurred. Production migration remains NOT RUN.


## 6. Repository-side contract review — 2026-12-15

Reviewed on the repository source snapshot at commit `89e994237ba7839e0edd69914197336246072ec7`:

- `0001_canonical_governance_schema.sql` declares the 21 canonical tables plus `schema_migrations`.
- `0002_runtime_consumer_tables.sql` declares the 18 runtime tables.
- `0003_indexes_and_constraints.sql` declares 39 explicit indexes.
- Source DDL for the sampled runtime consumers matches the corresponding migration columns for `risk_envelopes_v2` (`src/risk/envelope.ts`), `agent_passports` (`src/economy/reputation.ts`), and the five durable certificate workflow tables (`src/provenance/durable-decision-certificate.ts`).

### Contract-verification gap found

The current `scripts/apply-d1-production-migrations.mjs` extracts table names and column names from CREATE TABLE statements and compares ordered column-name arrays. It does **not** compare declared types, NOT NULL, defaults, primary-key shape, UNIQUE/CHECK/FK constraints, or index definitions.

For migration 0003, `verifyTableContracts()` sees no CREATE TABLE statements, so it verifies no index contract at all. The companion `scripts/test-d1-production-migration-contract.mjs` checks that 39 indexes exist by count and checks one exact runtime column list (`agent_passports`); it does not compare all 39 index names/column order/direction or all 42 table definitions. Its success messages therefore must not be interpreted as proof of exact full schema equality.

This is a **runner and test coverage gap**, not evidence that the migration SQL is malformed. The current runner remains safely restricted to `aston-d1-rehearsal`; do not weaken its target guard.

### Current read-only API attempt

A new read-only catalog query against the known production D1 UUID returned Cloudflare `SQLITE_AUTH` (HTTP 400) in this session. No query result was obtained and no write was performed. The previously captured production/staging inventory remains historical evidence; the fresh live 40-table comparison is **BLOCKED**, not PASS.

### Disposition and required next action

- SQL table inventory: source declares 21 canonical + 18 runtime + 1 ledger.
- Sampled runtime source DDL: matches migration column shapes for the three source areas listed above; this is not a complete 18/18 source audit.
- Exact 42-table schema comparison: **OPEN**.
- Exact 39-index comparison: **OPEN**.
- Constraint/default/type/PK comparison: **OPEN**.
- Fresh production/staging catalog comparison: **BLOCKED** by `SQLITE_AUTH`.
- Production/staging writes, migration execution, Worker binding changes, and deployment: **NOT PERFORMED**.

The next code task is a separately reviewed, rehearsal-only contract-verifier hardening change: compare full SQLite table metadata and constraints, compare every explicit index by name and ordered key columns/direction, and add negative tests for type/default/constraint/index drift. Preserve the current rehearsal-only target allowlist. Only after those tests pass should the exact live read-only inventory be retried when the required read permission is available.
