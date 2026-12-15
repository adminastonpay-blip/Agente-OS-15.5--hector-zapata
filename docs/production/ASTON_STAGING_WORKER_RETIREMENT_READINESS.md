# ASTON OS 15.5 — Post-retirement single-Worker reconciliation

**Date:** 2026-12-15  
**Status:** READ-ONLY RECONCILIATION AUDIT COMPLETE / CONFIGURATION CHANGES NOT AUTHORIZED  
**Repository:** `adminastonpay-blip/Agente-OS-15.5--hector-zapata`  
**Permanent Worker:** `agente-os-15-5-hector-zapata`

## 1. Executive result

The residual Cloudflare Worker `aston-engineering-api-staging` was removed after separate explicit approval. A subsequent Cloudflare inventory returned exactly one deployed Worker script:

- `agente-os-15-5-hector-zapata`

The production Worker still exists and its `DB` binding still points to production D1 `db1` (ID `04ef0fcc-cf13-494c-8752-a300d6e6fe90`).

The staging Worker's DB binding had been removed before deletion. The Worker deletion was performed without the force option. The post-delete inventory confirmed that the staging Worker is absent and the production Worker and production DB binding remain present.

This completes removal of the residual deployed staging script. It does **not** complete repository/configuration reconciliation or production readiness.

## 2. Exact Cloudflare state verified after deletion

| Item | Post-operation observation |
|---|---|
| Worker inventory | Exactly one script: `agente-os-15-5-hector-zapata` |
| Residual Worker `aston-engineering-api-staging` | Not present |
| Production Worker | Present |
| Production `DB` binding | Present; still points to D1 ID `04ef0fcc-cf13-494c-8752-a300d6e6fe90` |
| Production Worker bindings | Read-only inventory; no changes made during this reconciliation audit |
| Production Cron schedules | Empty in the latest read |
| Production workers.dev | Enabled |
| Production Preview URLs | Enabled |
| Production observability | Logs/invocation logs enabled; top-level observability and traces disabled in the latest script-settings read |

No production Worker deployment, binding change, D1 write/migration, queue operation, secret change, DNS/route change, or configuration update was performed during this reconciliation audit.

## 3. Repository configuration inventory on main

The source repository still contains multiple Wrangler profiles. These are configuration files, not proof that corresponding remote Workers exist.

### 3.1 Production profile — `wrangler.toml`

- Name: `agente-os-15-5-hector-zapata`.
- Main production D1 binding remains declared.
- Production ETL queue is `aston-global-queue`.
- A Preview producer is still declared for `aston-global-queue-preview`.
- Preview D1 and Vectorize overrides are declared in `[previews.*]`.
- The live Worker currently reports Preview URLs enabled.

**Risk / hold:** historical/live inventory associates `aston-global-queue-preview` with the production Worker as a consumer. Do not activate or test production Preview while its producer/consumer topology remains shared. Do not remove Preview bindings or change Preview URL settings without a separately reviewed change and explicit approval.

### 3.2 Legacy integration profile — `wrangler.staging.toml`

- Declares Worker name `aston-os-21x-audit-staging`; this is not the deleted `aston-engineering-api-staging`.
- Declares dedicated staging D1 `aston-rag-staging-db` (ID `457d72d6-388b-4dad-bdd0-b32d3e905e00`).
- Declares the dedicated queue `aston-os-15-5-integration-staging` as producer and consumer.
- Declares staging Vectorize and Worker-scoped Durable Object classes.
- No Worker with this exact name was present in the post-deletion live Worker inventory.

The manual workflow `.github/workflows/deploy-isolated-staging.yml` can apply remote migrations to the staging D1 and deploy this profile after its typed confirmation. It was not run during this audit. Keep it unused until the project explicitly decides whether isolated, temporary Cloudflare integration tests remain part of the operating model.

### 3.3 Audit-only profile — `wrangler.audit-only-staging.toml`

- Declares Worker name `aston-os-21x-audit-only-staging`.
- Declares Workers AI and a Worker-scoped SQLite Durable Object for SafetyInterlock.
- Does not declare D1, Queue, R2, Vectorize, Hyperdrive, or session bindings.
- No Worker with this exact name was present in the post-deletion live Worker inventory.

The manual workflow `.github/workflows/deploy-audit-only-staging.yml` can deploy this profile and install its audit secret. It was not run during this audit.

### 3.4 AUPC registry profile — `wrangler.registry.toml`

- Declares a separate Worker named `aston-aupc-key-registry`.
- Uses `src/registry-worker.ts` and a Worker-scoped SQLite Durable Object.
- Sets `workers_dev = false`.
- The Cloudflare CI workflow runs a Wrangler dry-run for this profile; that does not deploy it.
- This Worker was not present in the post-deletion live Worker inventory.

**Architecture decision still required:** decide whether the registry is to be embedded/hosted through the permanent Worker or retained as a separately governed service. Do not deploy it or change the production binding topology as part of this reconciliation without an explicit architecture and operational approval.

## 4. Workflow classification

| Workflow | Current role | Operational consequence |
|---|---|---|
| `.github/workflows/cloudflare-ci.yml` | CI tests, production Wrangler dry-run, registry Wrangler dry-run, local Miniflare checks | Does not deploy a remote Worker |
| `.github/workflows/audit-staging-validation.yml` | PR validation: safety/security tests, focused TypeScript, staging-boundary test | No remote staging deployment or Wrangler dry-run in its current content |
| `.github/workflows/validate-audit-only-staging.yml` | Path-scoped audit-only validation | Local checks; no remote deployment |
| `.github/workflows/deploy-isolated-staging.yml` | Manual workflow | Can apply remote staging D1 migrations and deploy an integration Worker |
| `.github/workflows/deploy-audit-only-staging.yml` | Manual workflow | Can deploy an audit-only Worker and install its secret |

No workflow above was run as part of this reconciliation audit.

## 5. Required decisions before configuration changes

1. **Production Preview isolation:** determine whether Preview URLs are needed at all. If not, prepare a separately approved change to disable them and reconcile the Preview-only producer/bindings. If they are needed, prove complete isolation from production queues and data before use.
2. **Single permanent Worker policy:** keep the production Worker as the only permanent ASTON OS 15.5 Worker. Clearly classify all other profiles as local-only or temporary/ephemeral, with explicit approval for any remote creation.
3. **Integration staging workflow:** decide whether to retain it as an unused, manually gated temporary-test tool or disable its remote deployment capability. Do not delete the isolated staging D1, queue, Vectorize index, or DO-related resources based only on this Worker retirement.
4. **Audit-only workflow:** decide whether the audit-only Worker is still required as an optional temporary test target. Do not deploy it by default.
5. **AUPC registry:** settle the separate-service versus single-Worker hosting architecture before any deployment or binding changes.
6. **Branch governance:** verify required status checks and branch protection using repository administration access before renaming or removing workflow jobs/triggers.

## 6. Production blockers remain separate

This reconciliation does not close these previously observed production-readiness gaps:

- `API_KEY` was observed as a `plain_text` binding rather than `secret_text`; no credential migration or rotation occurred.
- `main` branch protection / required checks require a fresh administrative verification.
- Production Preview remains enabled and has a shared-queue isolation concern.
- The previously observed RBAC authorization-role-matrix failure needs fresh test evidence of resolution.
- Durable signer / Q0.5 lifecycle and post-quantum no-downgrade gaps require fresh code and CI evidence.
- SLSA/provenance and private GitHub Actions billing behavior require current run evidence.
- Production D1 schema/migration readiness and release/rollback proof remain independent gates.

## 7. Explicitly unchanged

- Production Worker source and deployed version.
- Production Worker bindings and secrets.
- Production D1 data and migrations.
- Production ETL queue and Preview queue.
- Durable Object namespaces.
- Vectorize indexes and R2 resources.
- GitHub workflows, branch protection, and repository visibility.
- All remaining Wrangler configuration files.

## 8. Conclusion

**Cloudflare deployed Worker inventory: ONE — verified.**  
**Repository declarative configuration: NOT YET ALIGNED.**  
**Production readiness: NOT DECLARED.**

The safe next action is a separate, reviewable pull request that documents and implements only the approved configuration decisions. Do not remove Preview bindings, change live Preview settings, disable manual workflows, deploy registry/staging Workers, migrate secrets, or modify production resources without explicit approval for each operation.
