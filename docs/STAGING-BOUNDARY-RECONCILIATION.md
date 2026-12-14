# Staging boundary reconciliation — 2026-11-21

## Status

**Investigation only. No Cloudflare resources, bindings, secrets, production files, or deployment settings were changed.**

This report records a configuration/documentation conflict found on `main`. It is not deployment approval.

## Verified findings

1. `docs/AUDIT-STAGING-RUNBOOK.md` describes `aston-os-21x-audit-staging` as an audit-only Worker. It says the profile intentionally has no D1, Queue, R2, Vectorize, Hyperdrive, or session bindings, and says only `GET /`, `GET /health`, and `POST /v1/audit-target` are exposed.
2. `wrangler.staging.toml` names that same Worker and account, but configures:
   - Queue producer and consumer on `aston-global-queue-preview`;
   - D1 binding `DB` to `aston-rag-staging-db`;
   - Vectorize binding `VECTORIZE` to `aston-rag-staging-index`;
   - `AI` and `SafetyInterlock`.
3. `src/audit/staging-route-guard.ts` currently allows `/v1/etl/ingest`, `/v1/rag/ingest`, and `/v1/rag/query` in addition to health and audit paths. This does not match the runbook's audit-only route description.
4. `src/audit/staging-endpoint.ts` deliberately strips DB, ETL_QUEUE, MISSIONS, JOURNAL, VECTORIZE, HYPERDRIVE, SESSION, and AI Gateway only from the *inner chat observation call*. That is a useful local safeguard, but it does not remove those bindings from the Worker environment or prevent the separately exposed ETL/RAG routes from using them.
5. `src/etl-ingest.ts` sends authenticated ETL jobs to `ETL_QUEUE` using the contract `{ tenant, actor, text, source, kind }`. `src/etl.ts` expects tenant, actor and text and writes to D1 and Vectorize.
6. `src/routes/v21.ts` has a separate `/v1/etl/enqueue` producer that sends `{ ...body, tenant, actor, ts }`. It does not enforce the ETL text/source/kind schema at the route before enqueueing.
7. `package.json` contains check and test scripts but no `deploy:staging` script. The expected workflow paths `.github/workflows/ci.yml`, `.github/workflows/ci.yaml`, `.github/workflows/deploy.yml`, and `.github/workflows/staging.yml` were not present at those exact paths; workflow inventory remains to be established from the repository tree/Actions API.
8. The root `wrangler.toml` maps production ETL to `aston-global-queue` and Preview ETL to `aston-global-queue-preview`. The staging config reuses the Preview queue. The Preview queue was previously observed to have active producers/consumer; it must be treated as shared, not as a newly isolated test queue.

## Risk assessment

- **High:** The audit runbook, staging route allowlist, and Wrangler bindings describe different security boundaries.
- **High:** The staging Worker can expose ETL/RAG paths while bound to shared Preview Queue and staging persistence resources, contrary to the audit-only runbook.
- **Medium:** Two ETL enqueue routes produce different message shapes. The generic route can enqueue a message without the required `text` field, causing consumer retries rather than a clean ingress rejection.
- **Unresolved:** The exact deployment workflow and Cloudflare Workers Builds configuration have not yet been reconciled. No deploy should be attempted until these are known.

## Recommended separation

Do not silently choose one profile or repurpose the existing Worker. Establish two explicit deployment profiles, each with a distinct Worker name and reviewed deployment command:

### A. Audit-only staging
- Keep only AI and the isolated SafetyInterlock Durable Object.
- Remove D1, Queue, Vectorize and all ETL/RAG routes from this profile.
- Match the route guard and runbook exactly: health plus secret-protected audit endpoint.
- Keep the existing `AUDIT_SECRET` out-of-band.

### B. Integration staging (separate follow-on)
- Use a distinct Worker name and separately provisioned D1, Vectorize and Queue resources.
- Do not attach `aston-global-queue-preview` while it is shared by other producers/consumers.
- Do not create resources until ownership, billing, consumers, retention, retry policy, and rollback are documented and approved.
- Normalize both ETL ingress paths to one validated schema before enabling a consumer.

## Required gates before any deployment

1. Inventory repository workflow files and Cloudflare Workers Builds settings; establish the exact deploy trigger and config path.
2. Verify the active Preview queue's producer/consumer associations and prove no existing workload depends on the proposed integration.
3. Agree on whether the existing `aston-os-21x-audit-staging` name is reserved for audit-only. Do not change its meaning in place.
4. Prepare separate configs and tests on an isolated branch; run targeted tests, typecheck, secret scan, and Wrangler dry-runs.
5. Review the diff and rollback plan. Deployment requires a separate explicit release decision.

## Change boundary

This investigation branch adds documentation only. It does not alter `wrangler.toml`, `wrangler.staging.toml`, application code, migrations, production resources, Cloudflare bindings, queue consumers, or secrets.


## Live Cloudflare reconciliation — 2026-12-14

**Read-only verification only.** The following observations were collected from the connected Cloudflare account on 2026-12-14. No binding, database, Worker, secret, queue, or deployment was changed.

### Actual deployed Worker identities and D1 bindings

- The account's deployed staging candidate inspected was `aston-engineering-api-staging`. Its live `DB` binding points to `db1` (database ID `04ef0fcc-cf13-494c-8752-a300d6e6fe90`).
- The production Worker `agente-os-15-5-hector-zapata` also points to `db1`. Its live binding was read only and left unchanged.
- The repository's `wrangler.staging.toml` names a different Worker: `aston-os-21x-audit-staging`. It configures `DB` to `aston-rag-staging-db`, but also configures the shared Preview queue `aston-global-queue-preview`, Vectorize, AI, and Durable Objects.
- Therefore, the live Worker named `aston-engineering-api-staging` is not proven to be the deployment target described by `wrangler.staging.toml`. Do not change its live binding based only on the file's staging database declaration.

### Live D1 catalog comparison

- `aston-rag-staging-db` exists in the intended account (ID `457d72d6-388b-4dad-bdd0-b32d3e905e00`) and currently contains 21 application tables.
- `db1` currently contains two application tables: `aston_engineering_audit` and `aston_engineering_tasks`.
- The staging database's live table definitions match the 21-table staging/application schema family, while `db1` is a separate, much smaller catalog. Table counts alone do not prove that the deployed staging Worker can safely use the staging database or that its routes and queue consumers are isolated.

### Activation / API blocker

- Cloudflare's Analytics Engine dashboard displayed an activation failure: “Something went wrong enabling Analytics Engine. Please try again later.”
- The connected Cloudflare read-only SQL API attempt returned HTTP 403 Authorization error, although Worker inventory and dataset introspection were available.
- No additional API token was created. A Cloudflare feedback report was submitted for the SQL authorization mismatch (submission ID `f939f7a8-f420-477c-b3a7-ba25302a90d9`).

### Updated decision

**Stage 3 remains BLOCKED / NOT CLOSED.** The immediate blocker is not merely the Analytics Engine activation: there is also a deployment-identity mismatch between the live Worker inspected and the Worker named in the repository staging configuration, plus an existing documented conflict between the audit-only runbook and integration bindings/routes.

Before any live binding change, establish which staging profile is intended, reconcile its exact Worker name and deploy command, confirm route/queue isolation, and review a rollback path. Keep production `DB → db1` unchanged. Do not deploy, migrate, or change bindings as part of this reconciliation.


## Approved architecture decision — 2026-12-14

**Decision approved by the project owner:** maintain two distinct staging Workers and do not repurpose one profile in place.

### Profile A — audit-only staging
- Reserved Worker identity: `aston-os-21x-audit-staging`.
- Purpose: bounded, secret-protected audit harness only.
- No D1, Queue, R2, Vectorize, Hyperdrive, or session bindings.
- Route allowlist must match the audit runbook: health/status plus the protected audit endpoint.
- The current `wrangler.staging.toml` is **not yet compliant** with this profile and must not be deployed as audit-only until its queue/D1/Vectorize bindings and route mismatch are resolved and tested.

### Profile B — integration staging
- New, distinct Worker identity to be proposed and reviewed before use (provisional name: `aston-os-15-5-integration-staging`; not yet provisioned).
- Dedicated integration resources only. The existing `aston-rag-staging-db` is a candidate D1 resource, not yet approved for binding to a Worker.
- Do not attach the shared `aston-global-queue-preview` queue. A separately isolated queue and consumer topology must be identified or provisioned only after billing, ownership, retention, retry, and rollback review.
- Integration routes and bindings must be explicit and tested independently of the audit profile.

### Required implementation order
1. Inventory deployment workflows and Cloudflare Workers Builds configuration; prove which config file is deployed by each trigger.
2. Reconcile audit-only route guard, runbook, and Wrangler config without changing the live Worker.
3. Define the integration Worker config with a unique name and dedicated resources; first perform static validation and Wrangler dry-run only.
4. Test D1 schema compatibility against disposable local fixtures. Do not run staging or production migrations as part of this step.
5. Verify queue isolation and consumer ownership before any integration binding is considered.
6. Present the exact diff, resources, cost implications, tests, and rollback plan for review.
7. Obtain separate explicit approval before provisioning resources, changing Cloudflare bindings, deploying either Worker, or running migrations.

### Non-negotiable production boundary
The production Worker `agente-os-15-5-hector-zapata` and its `DB → db1` binding remain unchanged. No production deployment, D1 write, migration, secret change, or route change is authorized by this architecture decision.


## Repository deployment inventory — verified 2026-12-14

This section supersedes any earlier statement that the dedicated audit-only workflow had not yet been identified.

### Existing audit-only profile (already present on main)

- Config: `wrangler.audit-only-staging.toml`
- Worker name: `aston-os-21x-audit-only-staging`
- Bindings: Workers AI and a Worker-specific SQLite Durable Object for `SafetyInterlock`; no D1, Queue, R2, Vectorize, Hyperdrive, or session bindings.
- Route test: `tests/staging-route-guard.audit-only.test.mts`, invoked by `npm run test:staging-boundary`.
- Validation workflow: `.github/workflows/validate-audit-only-staging.yml`; runs on PR paths affecting the audit-only surface and on its designated feature branch. It runs `npm ci`, `npm run check`, the route-boundary test, `npm run test:security`, and a Wrangler dry run.
- Deployment workflow: `.github/workflows/deploy-audit-only-staging.yml`; manual `workflow_dispatch` only. It requires the exact typed confirmation `DEPLOY-AUDIT-STAGING`, verifies staging-specific Cloudflare secrets/account selector and `AUDIT_SECRET`, runs checks and dry-run, then deploys `wrangler.audit-only-staging.toml` and installs the audit secret on that Worker.
- This workflow has not been executed as part of this inventory. Its existence is not evidence of a deployed Worker.

### Legacy staging profile (not suitable as audit-only)

- `wrangler.staging.toml` names `aston-os-21x-audit-staging`, not the audit-only Worker above.
- It attaches `aston-global-queue-preview`, D1 `aston-rag-staging-db`, Vectorize `aston-rag-staging-index`, AI, and several Durable Object bindings.
- Its route guard retains ETL/RAG integration routes. Do not use this config to deploy the audit-only Worker.

### General CI and deployment behavior

- `.github/workflows/cloudflare-ci.yml` is validation CI. It runs local D1 rehearsals, security/observability/proof/PQ tests, and Wrangler dry-runs for production, legacy staging, and registry configs. It does not deploy.
- `.github/workflows/supply-chain-assurance.yml` builds a dry-run Worker bundle, SBOM, signed SLSA provenance and independent verification. It does not deploy.
- `package.json` contains `deploy: "wrangler deploy"`, but no `deploy:staging` script. Do not run the root deploy script for staging; root `wrangler.toml` is production configuration.
- The historical Workers Builds record in `docs/PREVIEW-BUILD-FAILURE-10067.md` records production command `npx wrangler deploy`, production auto-build disabled, Preview enabled with `npx wrangler preview`, and a Preview failure caused by the account Durable Object namespace limit. This is a historical configuration record, not a fresh live read of current Workers Builds settings.

### Integration staging — current gap

No repository config, deployment workflow, or distinct Worker identity for `aston-os-15-5-integration-staging` was found by exact-name/code search. The local P1 full-integration test Worker is a local test harness, not a Cloudflare integration-staging deployment.

Therefore the approved two-profile architecture is only partially implemented:
- Audit-only staging: configuration, tests, validation workflow, and gated manual deployment workflow exist in source; remote deployment is unverified.
- Integration staging: not yet implemented; no new Cloudflare resources or bindings are approved by this inventory.

### Next safe implementation step

Create a documentation/specification and static-validation change for the integration-staging profile only after confirming the exact required D1 schema, Vectorize embedding dimensions/model compatibility, independent queue ownership/consumer, Durable Object classes/namespaces, secrets, routes, workflow triggers, and rollback. The existing 21-table staging D1 is a candidate, not a binding authorization. Do not create resources, change bindings, run migrations, or deploy until a separate review and explicit release approval.
