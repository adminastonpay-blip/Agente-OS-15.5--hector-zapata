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

## 2. What is not yet proven

The above evidence does **not** establish that the live Worker has the expected Analytics Engine binding, that data points are accepted, retained and queryable, that dashboards are fresh, or that alerts reach an operator. A declared Wrangler binding and successful dry-run are not live telemetry evidence.

The health and anomaly evaluators consume pre-aggregated windows. Unit tests do not prove that a live or staging collection/query path supplies fresh, authorized windows to those evaluators.

No active on-call coverage, monitored alert destination, measured operational SLO, or completed incident/tabletop rehearsal is claimed by this baseline.

## 3. Execution slices

### 8A — Configuration and evidence reconciliation

- Compare the tracked `OBSERVABILITY` binding and dataset name with the intended Cloudflare Worker/environment using read-only inspection.
- Record resource identity, binding presence, environment, access path, observation timestamp and result. Do not expose credentials or account identifiers unnecessarily.
- Distinguish `configured in source`, `present in account`, `write observed`, `query observed`, and `alert delivery tested` as separate states.
- Do not change production bindings or create resources in this slice.

### 8B — Controlled telemetry ingestion and query proof

- Use an already isolated non-production environment only after its resource isolation is independently established.
- Emit a synthetic, non-sensitive test point through the existing bounded telemetry contract.
- Query the exact dataset and demonstrate visibility, freshness, dimensions and retention behavior.
- Verify that missing binding, write rejection, query failure and stale data remain visible as unavailable/unknown; telemetry failure must not alter unrelated business responses.
- No R2 dependency and no durable write per request.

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

## 4. Privacy, security and performance constraints

- No request bodies, prompts, query strings, credentials, authorization headers, raw IPs, tenant IDs or actor IDs in global telemetry dimensions.
- Route, method, outcome, operation and deployment profile labels remain bounded.
- Analytics Engine and logs remain telemetry sinks, not authoritative audit/evidence ledgers.
- Do not append every span/sample to the SafetyInterlock audit chain or AUPC receipt store.
- No synchronous durable write on the request hot path for telemetry completeness.
- Telemetry failure is best-effort only where policy permits; required evidence failures remain fail-closed/indeterminate.
- No production deployment, binding mutation, secret change, D1 migration/write, R2 action, or resource deletion in Stage 8A.

## 5. Acceptance criteria

Stage 8 cannot be marked complete until dated evidence proves:

1. Correct live environment/resource-to-binding mapping.
2. Synthetic telemetry write and subsequent query in an isolated approved environment.
3. Query freshness, retention behavior and bounded dimensions.
4. Metrics-to-health/anomaly evaluator integration with stale/insufficient data classified unknown.
5. Alert delivery to a monitored destination, including deduplication and failure behavior.
6. Privacy/redaction and telemetry failure-isolation tests.
7. Named operational ownership and a completed tabletop with tracked corrective actions.

## 6. Current gate

**Current state: repository instrumentation and CI tests are present; live ingestion, query, alert delivery and operational rehearsal remain unverified.**

The next safe action is read-only verification of the configured binding/resource mapping. Any staging write test or Cloudflare resource change requires a separately reviewed scope and explicit approval. Production remains NO-GO until all critical production gaps are closed.
