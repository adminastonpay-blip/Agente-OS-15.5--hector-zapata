# ASTON OS 15.5 — Integration staging implementation gates

**Date:** 2026-12-14  
**Status:** DESIGN / STATIC EVIDENCE ONLY — NOT DEPLOYABLE  
**Target Worker (provisional):** `aston-os-15-5-integration-staging`  
**Branch:** `docs/integration-staging-implementation-gates-2026-12-14`  
**Production boundary:** unchanged; production Worker `agente-os-15-5-hector-zapata` remains bound to `db1`.

## 1. Decision

Implement integration staging as a second, independent staging profile. Do not repurpose the audit-only Worker, the legacy staging Worker, or the existing `aston-engineering-api-staging` deployment.

This change is a design gate only. It does not authorize Cloudflare resource creation, binding changes, secret changes, migrations, deployment, or production changes.

## 2. Verified repository evidence

- `wrangler.audit-only-staging.toml` defines `aston-os-21x-audit-only-staging`, with Workers AI and a Worker-specific SQLite Durable Object binding for `SafetyInterlock`; it has no D1, Queue, R2, Vectorize, Hyperdrive, or session bindings.
- `wrangler.staging.toml` is a legacy integration-style profile, not audit-only. It names `aston-os-21x-audit-staging` and binds D1, the shared `aston-global-queue-preview`, Vectorize, AI, and Durable Objects. It must not be deployed as the audit-only profile.
- The live Worker `aston-engineering-api-staging` was observed using the same D1 database ID as production. It is not an acceptable integration target until its isolation is explicitly proven; do not change it blindly.
- `aston-rag-staging-db` is a separate candidate D1 database (ID `457d72d6-388b-4dad-bdd0-b32d3e905e00`), not an approved binding.
- `migrations-staging/0001_staging_baseline.sql` contains the same SQL statement body as `schema.sql`; the baseline adds four introductory comment lines. This source-level comparison does not prove that the live staging D1 has the expected schema, migration history, or compatibility with every runtime query.
- `package.json` has a root `deploy` script only; it invokes `wrangler deploy` and therefore must not be used as a staging deploy command. No `deploy:staging` script is defined.
- Existing local P1 full-integration tests are local test harnesses, not proof of a deployed Cloudflare integration environment.

## 3. Provisional profile contract

The proposed integration profile must have a unique Worker name and explicit configuration file, separate from both audit-only and production profiles.

| Component | Required isolation / decision |
|---|---|
| Worker | New identity `aston-os-15-5-integration-staging`; not provisioned |
| D1 | Dedicated non-production database only; `aston-rag-staging-db` remains a candidate pending schema and ownership review |
| Queue | Dedicated queue and consumer topology; never attach shared `aston-global-queue-preview` |
| Vectorize | Dedicated index; verify existence, dimensions, metric, embedding model/version, and tenant namespace strategy before binding |
| Durable Objects | Dedicated namespaces for every class used; verify class migrations and storage compatibility |
| AI | Explicitly document model binding and limits; do not infer that AI binding implies production parity |
| Secrets | Separate staging credentials; prove presence/type without exposing values; no reuse of production credentials |
| Routes/domains | Staging-only hostname and route allowlist; no production hostname or route overlap |
| Observability | Separate dataset/namespace where supported; Analytics Engine activation/API authorization remains an external blocker |
| Deployment | Dedicated workflow with explicit typed confirmation, environment-scoped credentials, dry-run, and rollback; no root deploy script |

## 4. Required evidence before configuration is considered ready

1. **D1 compatibility:** compare the live candidate database catalog, columns, indexes, constraints, and migration history against the canonical schema and runtime query dependencies. Validate on disposable/local fixtures first. Do not run remote migrations during this gate.
2. **Queue isolation:** identify all producers, consumers, retry/DLQ settings, retention, ownership, and billing for the current Preview queue. Specify a separate queue and consumer contract; do not bind the shared queue.
3. **Vectorize compatibility:** verify the candidate index exists and record dimensions, metric, embedding model/version, metadata filters, and tenant isolation. Missing or mismatched evidence means NOT VERIFIED.
4. **Durable Object isolation:** enumerate all classes referenced by the integration entry points, namespace IDs, SQLite/class migration requirements, and cross-environment bindings.
5. **Secret separation:** enumerate required secret names and auth contracts; prove staging credentials are independent of production. Never record secret values.
6. **Route and data boundaries:** derive the integration route allowlist from actual route registration and tests; prove no audit-only route expansion and no production endpoint overlap.
7. **Deployment provenance:** define the exact workflow/config path and connect commit → build → artifact digest → deployed Worker version. A dry-run or SLSA provenance alone is not proof of deployment.
8. **Rollback:** document how to disable staging routes/Worker and restore the prior staging version without touching production data or resources.

## 5. Static implementation sequence

- A. Finish the read-only inventory of D1 schema/history, queue topology, Vectorize metadata, Durable Object namespaces, route registrations, and staging secret names.
- B. Add a new `wrangler.integration-staging.toml` only after every resource identifier and binding contract is evidenced. Use placeholders only in documentation, never in a deployable config.
- C. Add local tests that reject production resource IDs, shared Preview queue IDs, production hostnames, and missing required integration bindings.
- D. Add a dedicated validation workflow that runs typecheck, targeted security and integration tests, and Wrangler dry-run against the new config. It must not deploy.
- E. Review the exact diff, costs, resource ownership, and rollback plan in a PR.
- F. Request a separate explicit approval before provisioning, binding, deploying, or migrating any Cloudflare resource.

## 6. Explicit non-goals

This work does not:
- change `wrangler.toml`, production bindings, production secrets, production routes, or production Worker;
- modify or deploy `aston-engineering-api-staging`;
- attach `aston-global-queue-preview`;
- run D1 migrations or writes against any remote database;
- create Cloudflare resources or consume additional API tokens;
- enable Analytics Engine or claim its blocker is resolved;
- deploy either staging profile.

## 7. Exit criteria

This design gate can be marked complete only when the resource inventory in section 4 is backed by current read-only evidence and a reviewed, isolated configuration/test PR exists. Integration staging itself remains **NOT PROVISIONED / NOT DEPLOYED** until a separate release approval and successful deployment verification.


## 8. Live Cloudflare inventory results — 2026-12-14

**Verification window:** 2026-12-14 15:26 UTC. Read-only Cloudflare API, Worker architecture diagrams, and D1 Studio catalog inspection. No resources, bindings, secrets, routes, queues, databases, or deployments were modified.

### Worker identity and binding findings

- `aston-engineering-api-staging` is deployed, but its live `DB` binding points to `db1`, which is also the production Worker database. It is not an isolated integration environment.
- Exact Cloudflare Worker searches found no deployed `aston-os-21x-audit-only-staging`, `aston-os-21x-audit-staging`, or `aston-os-15-5-integration-staging`.
- The source-level audit-only config/workflow exists, but its remote Worker is not present under the expected identity. Do not claim Profile A deployed.
- The deployed engineering staging Worker has no bound secrets in the secret-name inventory. Production secret names returned `AUDIT_SECRET`; no secret values were read.
- The production Worker currently owns the enumerated Durable Object namespaces. No separate integration namespace set was found.

### D1 catalog results

Direct D1 Studio catalog inspection:
- `aston-rag-staging-db`: 21 application tables.
- `db1`: 2 application tables.
- `aston_vbc_registry`: 3 application tables.
- `d1-aston`: 0 application tables.

The Cloudflare D1 list metadata's deprecated `num_tables` field returned zero for all listed databases, so direct catalog inspection is the authoritative count in this evidence record. The 21-table database is a candidate only. Schema/query compatibility and migration history still require comparison; no remote migration or write was run.

### Queue results

The account contains seven queues. `aston-global-queue-preview` has one consumer, the production Worker, and no producer listed. `aston-global-queue` has the production Worker as both producer and consumer. No separate integration queue/consumer was found. The shared Preview queue is explicitly rejected for integration staging.

### Vectorize results

`aston-rag-staging-index` exists with 1024 dimensions, cosine metric, and zero vectors. The account metadata does not establish embedding model/version compatibility or tenant isolation. Do not mark the RAG resource ready.

### Gate decision

- D1 candidate identified, but compatibility not proven.
- Queue isolation gate failed: Preview queue is consumed by production.
- Vectorize candidate exists but is empty and model compatibility is unverified.
- Integration Worker identity and dedicated Durable Object namespaces are absent.
- No secret, route, or deployment approval is implied by this inventory.

**Result: implementation gate remains BLOCKED.** Next code change must remain static/test-only until a dedicated queue/resource contract and complete isolation evidence exist. Do not modify `aston-engineering-api-staging`, production `DB → db1`, or any live Cloudflare resource.


## 9. D1 baseline and queue configuration validation — 2026-12-14

- The canonical `schema.sql` and `migrations-staging/0001_staging_baseline.sql` have matching normalized definitions for all 21 tables and 21 indexes.
- Live `aston-rag-staging-db` has the same application table/index inventory, plus Cloudflare internal `_cf_KV`. Its catalog does not contain `d1_migrations`; migration history is therefore not established. Schema shape alignment is not equivalent to proof of migration application history.
- Live `db1` contains only the two engineering task/audit application tables plus internal `_cf_KV`.
- `wrangler.staging.toml` currently declares `aston-global-queue-preview` as a producer and consumer. The live queue has the production Worker as its consumer. This is a hard isolation failure, despite the comments in the config. The file must not be deployed as staging until the queue is separately provisioned and ownership/consumer topology is verified.
- No migration, D1 write, queue change, binding change, secret change, or deployment was performed.

**Gate outcome:** staging D1 schema shape = candidate match; migration provenance = NOT VERIFIED; staging queue isolation = FAIL. Integration staging remains BLOCKED / NOT DEPLOYED.
