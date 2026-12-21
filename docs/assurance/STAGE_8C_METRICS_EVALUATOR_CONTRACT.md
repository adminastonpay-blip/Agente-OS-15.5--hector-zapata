# ASTON OS 15.5 — Stage 8C Metrics-to-Evaluator Contract

**Status:** IMPLEMENTATION PROPOSAL — CI and review pending  
**Scope:** deterministic projection from already-authorized aggregate metrics to operator alert candidates.

## Implemented in this branch

- `src/observability/anomaly-pipeline.ts` composes the existing pure multi-window evaluator with a deterministic alert-candidate projection.
- `tests/observability-anomaly-pipeline.test.mts` covers healthy input, warning/critical anomaly projection, stale and under-sampled data, invalid metrics, scope-isolated deduplication and privacy boundaries.
- `test:observability` includes the new contract tests.

## Data and trust boundary

The pipeline accepts the same pre-aggregated metric windows as `evaluateMetricAnomalies`. The caller must authenticate, authorize and scope the source query before invoking it. The `scopeFingerprint` is an opaque lowercase SHA-256 fingerprint used only to prevent deduplication collisions across scopes; it is not an authorization credential or proof that the caller performed authorization.

The pipeline does not query Analytics Engine, infer tenant scope, persist state, send notifications, or invoke a control action. It returns alert candidates only. A caller must not pass raw tenant, actor, route, credential, IP, request-body or payload values.

## Candidate classification

- `error_rate_spike` and `p95_latency_spike` become `anomaly` candidates.
- Invalid, stale, insufficient-sample and insufficient-baseline conditions become `telemetry_quality` candidates.
- Severity is inherited from the evaluator; invalid metric structure remains critical.
- Healthy evaluations produce no candidates.
- A candidate dedupe key is SHA-256 over the versioned namespace, scope fingerprint, anomaly code and current window boundaries. Re-evaluating the same anomaly for the same scope/window yields the same key.

## Explicit limitations

This slice proves the deterministic software boundary using fixtures. It does **not** prove that production or staging Analytics Engine queries produce these aggregate windows, that an alert is persisted or delivered, that deduplication survives process restarts, or that an operator receives/responds to a notification. No production resource, Worker deployment, Analytics Engine dataset, D1, R2, secret, binding or Cloudflare account setting is changed by this branch.

## Acceptance evidence still required

1. CI passes for the new pipeline tests and existing observability suite.
2. An approved non-production source adapter or fixture reproduces the documented Analytics Engine aggregation contract, including percentile semantics and time-window boundaries.
3. Integration evidence shows the authorized aggregate result reaches this pipeline without leaking scope identifiers.
4. A durable deduplication store and monitored alert destination are separately designed and tested before claiming delivery.
5. Failure tests cover query failure, malformed rows, stale data, insufficient samples, duplicate delivery attempts and unavailable alert destination.

**Gate:** Stage 8C remains in progress until source-to-evaluator integration is proven. Stage 8D remains separate for delivery, responders and operational rehearsal. Production remains NO-GO.
