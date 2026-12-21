# ASTON OS 15.5 — Stage 8 Observability & Operations Evidence Baseline

**Status:** IN PROGRESS — documentation/evidence slice only  
**Baseline commit:** `9487ea7c0a0ddeb5ece577bee8c86671ac856337`  
**Baseline date:** 2026-12-21  
**Scope:** observability ingestion, queryability, alerting, operational response and evidence quality.

## 1. Verified repository facts

At the baseline commit:

- `src/observability/request-span.ts` creates W3C-compatible request trace context, bounded route labels, structured request-span logs, and best-effort Analytics Engine data points.
- `src/observability/operation-span.ts` emits bounded child operation spans for D1 health and audit verification operations.
- `src/observability/scheduled-event.ts` emits an explicit `unconfigured_noop` signal; it does not perform scheduled operational work.
- `wrangler.toml` declares an Analytics Engine dataset binding named `OBSERVABILITY` with dataset `Engine-Analilycs`.
- The request tracing documentation and production gap register distinguish repository configuration from proof of live ingestion.
- The `test:observability` suite and post-merge workflow `ASTON Observability Anomaly Tests` passed for the baseline commit.
- Post-merge Cloudflare CI run `50708463010` completed successfully for this commit.

## 2. Initial read-only live observation

Cloudflare's read-only Worker architecture inspection returned the following for `agente-os-15-5-hector-zapata` at **2026-12-21 01:59:31 UTC**:

- Worker logs: **enabled**.
- Worker traces: **disabled**.
- Deployed `OBSERVABILITY` Analytics Engine binding: **present**, mapped to dataset `Engine-Analilycs`.
- Deployment observed: `9b1e3003-245a-4e0b-8ad7-b0c70638a4df`, with one version receiving 100% traffic.
- Preview URLs: disabled.

This closes only the resource-presence check for the observed Worker. It does not prove Analytics Engine write acceptance, queryability, retention, dashboard freshness or alert delivery. Tracing being disabled is a concrete Stage 8 gap. No Cloudflare configuration was changed.

### 2.1 Read-only Analytics Engine SQL observation

A read-only Cloudflare Analytics Engine introspection and aggregate SQL query was performed on **2026-12-21** against the account containing the Worker. No telemetry was written and no Worker/resource configuration was changed.

- Dataset discovered: `events.analyticsEngine.Engine-Analilycs`.
- Schema introspection succeeded; standard Analytics Engine columns (`timestamp`, `blob1..blob20`, `double1..double20`, `index1`) were available.
- Aggregate query over all retained rows returned **16 rows**, earliest timestamp **2026-12-04 17:34:09**, latest timestamp **2026-12-11 11:35:17**.
- A separate rolling 24-hour aggregate query returned **0 rows**.
- The SQL API query was read-only (`SELECT` only); no dimensions or event payloads were retrieved.

Interpretation: dataset discovery and SQL queryability are proven for the account. Historical points exist, but the newest observed point is dated 2026-12-11 and there were no points in the preceding 24 hours at observation time. This is **not** proof of current ingestion, a staging write/query test, or retention policy. Treat live telemetry freshness as **stale/unverified** until an isolated non-production write followed by a query is proven.

The dataset inspected belongs to the account that contains the production Worker. It was inspected read-only solely to establish current evidence; it must not be used for synthetic test writes. A separate isolated non-production dataset/resource must be independently identified before executing the 8B write/query test.

### 2.2 Isolated 8B write and query evidence — 2026-12-21

A separately isolated temporary Cloudflare Worker and Analytics Engine dataset were used for a controlled non-production smoke test. The production Worker and its `Engine-Analilycs` dataset were not used for synthetic writes.

**Isolated resource**
- Temporary Worker: `aston-stage8b-analytics-isolated`.
- Dataset: `aston_stage8b_isolated_20261221`.
- Binding: `AE_STAGE8B` → isolated dataset above.
- No D1, R2, Durable Object, Queue or secret bindings were configured on this temporary Worker.
- `workers.dev` was enabled only for the one-shot invocation, with Preview URLs disabled.
- The fetch handler accepted one fixed, unguessable path, one GET invocation, and one fixed synthetic point; it accepted no caller-supplied telemetry payload.
- The temporary endpoint returned the one-shot submission confirmation to the operator.

**Observed query result**
A subsequent read-only SQL query against the isolated dataset returned **7 rows**. The newest row was:

| Field | Observed value |
|---|---|
| Timestamp | `2026-12-21 09:11:30 UTC` |
| `blob1` | `aston_stage8b_smoke` |
| `blob2` | `manual_one_shot` |
| `blob3` | `isolated` |
| `index1` | `stage8b-smoke` |
| `double1` | `1` |

The other six rows were earlier `scheduled_test` events from the temporary cron experiment at 05:00–05:05 UTC. The cron schedule was subsequently removed; a final schedules read returned an empty array. The additional six rows are retained as part of the isolated test history and are not counted as production telemetry.

**Containment verification after the one-shot call**
- Worker script subdomain: `enabled: false`.
- Preview URLs: `previews_enabled: false`.
- Cron schedules: empty.
- No production Worker, production Analytics Engine dataset, D1, R2, secrets or production deployment was modified.

**Conclusion:** isolated Analytics Engine write acceptance and subsequent SQL visibility are **PROVEN** for this synthetic test. This does not prove ingestion from the production Worker, production dataset freshness, production retention behavior, dashboard freshness, metrics-to-evaluator integration, alert delivery or operational response. The temporary Worker resource remains isolated; its public subdomain is disabled.

## 3. What is not yet proven

The above evidence does **not** establish that the live production Worker is currently emitting fresh Analytics Engine points, that production data is retained according to a defined policy, that dashboards are fresh, or that alerts reach an operator. A declared Wrangler binding and successful dry-run are not live telemetry evidence.

The health and anomaly evaluators consume pre-aggregated windows. Unit tests do not prove that a live or staging collection/query path supplies fresh, authorized windows to those evaluators.

No active on-call coverage, monitored alert destination, measured operational SLO, or completed incident/tabletop rehearsal is claimed by this baseline.

## 4. Execution slices

### 8A — Configuration and evidence reconciliation

- Compare the tracked `OBSERVABILITY` binding and dataset name with the intended Cloudflare Worker/environment using read-only inspection.
- Record resource identity, binding presence, environment, access path, observation timestamp and result. Do not expose credentials or account identifiers unnecessarily.
- Distinguish `configured in source`, `present in account`, `write observed`, `query observed`, and `alert delivery tested` as separate states.
- Do not change production bindings or create resources in this slice.

### 8B — Controlled telemetry ingestion and query proof

- **Completed for an isolated non-production resource:** a single fixed synthetic point was accepted by Analytics Engine and subsequently returned by a read-only SQL query.
- The isolated test used a dedicated Worker and dataset, not the production Worker or production dataset.
- The temporary workers.dev subdomain and cron schedule were disabled and independently read back as disabled/empty after the test.
- This proves the isolated Analytics Engine write/query path only; it does not prove production ingestion or retention policy.
- R2 is out of scope and is not required for this evidence slice.

### 8C — Metrics-to-evaluator and alert path

- Define authoritative metric source, aggregation windows, freshness limit, minimum sample count, and bounded labels.
- Prove collected aggregates reach the existing health/anomaly evaluator using a faithful integration fixture or approved staging source.
- Test threshold crossings, recovery, duplicate samples, empty/stale windows and alert deduplication.
- An anomaly is an investigation signal, not proof of malicious activity. No automatic sensitive action is introduced.

### 8D — Operational response and rehearsal

- Identify a monitored alert destination and named primary/backup responders before claiming alert routing operational.
- Define service/dependency inventory, escalation, evidence preservation, release freeze and communications ownership.
- Conduct a tabletop for Analytics Engine unavailable, telemetry stale, elevated 5xx, and SafetyInterlock unavailable. Record actions and owners.
- Do not publish availability, latency, RTO/RPO or response-time claims until measured and approved.

## 5. Privacy, security and performance constraints

- No request bodies, prompts, query strings, credentials, authorization headers, raw IPs, tenant IDs or actor IDs in global telemetry dimensions.
- Route, method, outcome, operation and deployment profile labels remain bounded.
- Analytics Engine and logs remain telemetry sinks, not authoritative audit/evidence ledgers.
- Do not append every span/sample to the SafetyInterlock audit chain or AUPC receipt store.
- No synchronous durable write on the request hot path for telemetry completeness.
- Telemetry failure is best-effort only where policy permits; required evidence failures remain fail-closed/indeterminate.
- No production deployment, binding mutation, secret change, D1 migration/write, R2 action, or resource deletion in Stage 8A.

## 6. Acceptance criteria

Stage 8 cannot be marked complete until dated evidence proves:

1. Correct live environment/resource-to-binding mapping.
2. Synthetic telemetry write and subsequent query in an isolated approved environment.
3. Query freshness, retention behavior and bounded dimensions.
4. Metrics-to-health/anomaly evaluator integration with stale/insufficient data classified unknown.
5. Alert delivery to a monitored destination, including deduplication and failure behavior.
6. Privacy/redaction and telemetry failure-isolation tests.
7. Named operational ownership and a completed tabletop with tracked corrective actions.

## 7. Current gate

**Current state:** repository instrumentation and CI tests are present; isolated non-production Analytics Engine write acceptance and SQL visibility are proven. Production ingestion/freshness, retention policy, evaluator integration, alert delivery and operational rehearsal remain unverified.

Production remains **NO-GO** until all critical production gaps are closed. No production deployment or mutation is authorized by this evidence update.
