# ASTON OS 15.5 — Readiness review for residual staging Worker retirement

**Date:** 2026-12-15  
**Status:** READ-ONLY AUDIT COMPLETE / RETIREMENT NOT AUTHORIZED  
**Target:** `aston-engineering-api-staging`  
**Permanent Worker to preserve:** `agente-os-15-5-hector-zapata`

## 1. Executive conclusion

The deployed Worker `aston-engineering-api-staging` is not an isolated staging environment. Its live `DB` binding points to production D1 `db1`, the same database ID used by the permanent production Worker.

The staging Worker has no enabled workers.dev subdomain, no custom Worker domains returned by the account API, no cron schedules, no tail consumers, no listed secret bindings, and no resource binding to a Cloudflare Queue. One deployment was returned by the deployment inventory, created 2026-11-23, with 100% of that Worker's traffic assigned to one version.

These observations reduce the apparent exposure surface, but they do **not** prove that the Worker has no external callers. Cloudflare Workers invocation analytics were subsequently queried for 2026-09-17 through 2026-12-15: no rows were returned for the residual staging Worker, while production invocation records were present. This is evidence of no recorded invocations in that analytics query/window, not proof of zero traffic or absence of callers. External source-system inventories and an exhaustive account/zone-wide reverse dependency graph remain incomplete.

**Decision: do not delete, disable, unbind, or redeploy this Worker yet.** Treat it as a residual production-adjacent script until a controlled retirement window is approved.

## 2. Live Cloudflare evidence (read-only)

Account inspected: the connected ASTON Cloudflare account.

| Check | Observation | Meaning |
|---|---|---|
| Worker script | `aston-engineering-api-staging` exists | Residual deployed script confirmed |
| Current binding | `DB` → `db1` (production D1 UUID `04ef0fcc-cf13-494c-8752-a300d6e6fe90`) | Critical shared-data dependency |
| Deployment inventory | One deployment; created 2026-11-23; one version at 100% | No evidence of a recent second deployment; not proof of zero traffic |
| workers.dev | `enabled=false`, `previews_enabled=false` | Default workers.dev route is disabled |
| Worker custom domains | Account API query for this service returned zero | No custom Worker domain found by this query |
| Cron schedules | Direct `GET /workers/scripts/{script_name}/schedules` returned `*/30 * * * *` (created 2026-11-19) | A production Cron Trigger is active every 30 minutes; earlier inventory result was incomplete and is superseded by this direct endpoint |
| Tail consumers | Empty | No tail consumer configured |
| Secret bindings | Empty | No Worker secrets listed by the secrets inventory |
| Queue bindings | No Queue resource binding in Worker settings/architecture scan | No direct queue binding found |
| Invocation analytics | No rows returned for this exact script across 2026-09-17–2026-12-15 | No invocation records observed in the queried Workers analytics window; not proof of no external callers |
| Production D1 metadata | Database `db1`, version `production`, 2 tables | Shared DB is confirmed production resource |
| Account queues | 8 listed; staging integration queue has 0 producers and 0 consumers | No queue consumer relationship for the residual Worker was found |

The Worker architecture scan is a bounded one-hop discovery. It is not proof of exclusive reachability or observed traffic. The absence of a route/domain does not exclude invocation through service bindings, API calls, or other account configurations not returned by the scan.

## 3. Repository and workflow dependency review

Searches on the default branch found references to the residual Worker in documentation describing the isolation gap. No application source, deployment workflow, or configuration was found targeting the exact deployed script name.

The tracked configuration `wrangler.staging.toml` names a different Worker, `aston-os-21x-audit-staging`; it is not a reliable deployment manifest for `aston-engineering-api-staging`.

The manual workflow `.github/workflows/deploy-isolated-staging.yml` deploys from `wrangler.staging.toml`, applies remote migrations to the declared staging D1, and installs a staging secret. It does not target the exact residual Worker name, but it is a mutating workflow and must remain unused during this retirement review.

The workflow `.github/workflows/deploy-audit-only-staging.yml` targets `wrangler.audit-only-staging.toml`, not the residual Worker. Neither manual workflow was run.

Repository searches also found no exact-name reference in runtime source. This is a code search result, not proof that external systems do not call the Worker.

## 4. Invocation telemetry and production exception investigation

Cloudflare GraphQL `workersInvocationsAdaptive` was queried for the residual staging Worker over 2026-09-17 00:00 UTC through 2026-12-15 23:59 UTC. The query returned no rows for `aston-engineering-api-staging`. A separate query for the permanent production Worker over 2026-11-17 00:00 UTC through 2026-12-15 23:59 UTC returned:

| Invocation status | Requests | Errors |
|---|---:|---:|
| `scriptThrewException` | 1,300 | 1,300 |
| `success` | 30 | 0 |
| **Total** | **1,330** | **1,300** |

Cloudflare defines `scriptThrewException` as an unhandled JavaScript exception in the Worker runtime (Workers error 1101); it is distinct from an HTTP status code. This makes the production error metric a real runtime-exception finding requiring investigation, not a generic HTTP 4xx/5xx interpretation. The official Cloudflare documentation recommends `wrangler tail` for further exception investigation.

Cloudflare Workers Observability Issues also returned one active issue for the production Worker: **“Handler does not export a scheduled() function”**, type `exception`, count `135`, with no resolved issues. The occurrence endpoint returned no retained occurrence records, but the telemetry query endpoint did return the underlying event logs.

**Root cause confirmed for the scheduled-exception stream:** the direct Worker schedules endpoint reports a Cron Trigger `*/30 * * * *` (every 30 minutes), created 2026-11-19. The live deployed bundle and `src/index.ts` on `main` both export `fetch` and `queue`, but no `scheduled()` handler. The repository `wrangler.toml` also contains no `[triggers]`/Cron declaration. The deployed Worker therefore receives scheduled events that its entrypoint does not handle.

A read-only Observability telemetry query for the last 7 days returned **183 distinct scheduled invocations** (549 log events, three records per invocation). Every invocation used cron `*/30 * * * *`, emitted the exact error **“Handler does not export a scheduled() function”**, and ran on deployed version `db1fa564-9d1f-4f04-b70a-f2de25cb04ae` (version 51). The runtime also emitted the warning that no ScheduledEvent handler exists. This directly confirms the root cause for the scheduled failures. It strongly explains the historical `scriptThrewException` volume; however, a complete 28-day one-to-one correlation of all 1,300 GraphQL errors was not established, so do not label every historical error as scheduled without that correlation.

The evidence points to a stale/unintended production Cron Trigger rather than a missing feature required by the current application code. This is a diagnosis, not authorization to remove the trigger. Do not add a no-op `scheduled()` handler merely to suppress the alert: that would conceal an unexplained production schedule. The safe candidate remediation is to remove the unused Cron Trigger only after confirming with the owner that no scheduled business operation is intended and obtaining explicit operation-specific approval. Until then, leave the Worker unchanged.

## 5. Data and safety implications

The shared D1 binding is the decisive blocker. The residual Worker may be capable of reading or writing the production database even though it has no Queue binding, routes, or secrets listed.

No SQL writes, migrations, application requests, queue messages, binding changes, secret changes, or deployments were performed in this audit.

Before retirement, the owner must decide whether any records, audit trails, or operational evidence associated with this script must be retained. The current audit did not inspect or export application records and must not assume the database is disposable: it is the production database.

## 6. Retirement gate — required before any mutation

All items below must be evidenced and reviewed before disabling or deleting the residual Worker:

1. **Invocation evidence:** retain the completed 2026-09-17–2026-12-15 staging analytics query (no staging rows returned) and the production telemetry evidence above. For retirement, no staging invocation rows do not by themselves pass the gate. For production readiness, resolve or explicitly accept the active Cron Trigger exception after owner confirmation.
2. **Caller inventory:** inspect account-wide Worker service bindings, routes, DNS/zone configuration, API clients, external schedulers, dashboards, and automation repositories for references to the script name and any known URL.
3. **D1 impact review:** establish whether the residual Worker has written to production D1, identify relevant audit timestamps using schema-aware read-only queries, and determine whether any records/evidence need preservation. Do not alter production D1.
4. **Owner confirmation:** obtain explicit confirmation that no external system or operator depends on the Worker.
5. **Recovery plan:** record the current deployment/version identity, export or preserve required configuration metadata, define restoration steps, and name the operator and rollback criteria.
6. **Change approval:** obtain a separate, explicit authorization naming the exact operation (disable, then later delete if appropriate), the target Worker, and the approved window.
7. **Post-change verification:** only after approval, verify the permanent production Worker, its D1 binding, routes, health, and telemetry remain unchanged.

A lack of observed traffic alone is not enough to pass the gate if telemetry coverage is incomplete.

## 7. Proposed staged retirement (not executed)

- **Stage A — Observe:** gather a defined period of request analytics and complete the caller inventory.
- **Stage B — Prepare:** document preservation, recovery, rollback and exact change steps.
- **Stage C — Containment:** if and only if separately approved, disable the residual Worker using the least disruptive reversible control available; do not touch its D1 or the permanent Worker.
- **Stage D — Monitor:** observe the agreed window for errors, failed callers, or production impact. Restore immediately if rollback criteria are met.
- **Stage E — Delete:** consider deletion only after successful containment and a second explicit approval. Preserve required evidence first.

This document does not authorize any stage C or stage E action.

## 8. Explicitly unchanged

- Permanent production Worker `agente-os-15-5-hector-zapata`
- Production D1 `db1`
- All bindings, routes, DNS, queues, Durable Object namespaces, Vectorize indexes, R2 buckets and secrets
- Worker deployments and versions
- GitHub Actions workflows and repository visibility

## 9. Final status

**RETIREMENT: BLOCKED / NOT AUTHORIZED.**

The deployed staging Worker has no obvious public entry point in the inspected inventory, but it remains bound to production D1. Cloudflare returned no invocation analytics rows for it during the queried 89-day period. Production analytics returned 1,330 invocations including 1,300 `scriptThrewException` statuses over the 28-day production window. The production exception stream is now explained at least for the scheduled portion: a live `*/30 * * * *` Cron Trigger invokes a Worker whose deployed code has no `scheduled()` handler; 183 such failed invocations were directly observed in 7-day telemetry, all on version 51. The full 1,300-error historical set has not yet been individually correlated. External callers of the residual staging Worker have not been conclusively ruled out. Retirement remains blocked; production Cron Trigger remediation requires owner confirmation and separate approval, and staging caller inventory remains outstanding.
