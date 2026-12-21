# ASTON OS 15.5 — Stage 8C Analytics Engine Adapter Contract

**Status:** implementation slice — CI/review pending  
**Base:** `0646f95ca92ca5bf2d76475efc182f425e9f897b`  
**Scope:** read-only Analytics Engine query contract and strict conversion of aggregate rows into the existing deterministic anomaly pipeline.

## Existing telemetry mapping

The existing request-span writer emits:

- `blob1`: bounded route template.
- `blob2`: bounded HTTP method.
- `blob3`: outcome (`success`, `redirect`, `client_error`, `server_error`).
- `blob4`: bounded deployment profile.
- `double1`: request duration in milliseconds.
- `double2`: HTTP status code.
- `_sample_interval`: Analytics Engine sample weight.

The SQL API applies sampling weights to `COUNT(*)` and `SUM(...)`; the p95 uses `quantileExactWeighted` with `_sample_interval` explicitly. The error-rate contract is explicitly **server errors / represented requests**; 4xx responses are not counted as server errors.

## Query contract

`buildAnalyticsEngineMetricsQuery` creates a parameterized, read-only query against one schema-qualified Workers Analytics Engine dataset. It limits the query to six completed one-minute buckets and returns only:

- `window_start_s`
- `sample_count`
- `error_count`
- `p95_latency_ms`

The account tag and UTC time bounds are parameters, not interpolated values. Dataset identifiers are validated before quoting. The query uses Cloudflare's supported `toStartOfInterval`, automatically sample-weighted `COUNT(*)` and `SUM(if(...))`, and explicitly weighted `quantileExactWeighted` operations.

## Adapter trust and quality behavior

- The caller remains responsible for authentication, Account Analytics Read authorization, query execution and supplying the scope fingerprint.
- The scope fingerprint is not an authorization credential. It must be a lowercase SHA-256 fingerprint for the exact authorized metric scope; no raw tenant, actor, route, request or customer identifier is accepted.
- The adapter accepts at most six rows, validates numeric bounds, rejects duplicate/misaligned/out-of-range windows and rejects invalid p95 values.
- Only immediately contiguous, sufficiently sampled baseline windows are passed to the evaluator. Missing/sparse baseline windows shorten the baseline; they are not silently replaced with fabricated zero history.
- A missing current bucket becomes a zero-sample current window, which the existing evaluator classifies as unknown/insufficient samples.
- A query failure or malformed response must be surfaced by the caller as unavailable/unknown. It must never be converted into a healthy evaluation.

## What this proves — and does not prove

The tests prove that a query-shaped Analytics Engine aggregate fixture is mapped into the evaluator with the documented weighting, window boundaries, error definition, p95 field and fail-unknown behavior.

This does **not** prove a live Analytics Engine API request, successful authentication, current production ingestion/freshness, production data correctness, durable alert storage, alert delivery, or operator response. No API token, account setting, Worker, dataset, binding, D1, R2, secret or production deployment is changed. R2 remains out of scope.

## Required next evidence

1. CI passes for the adapter and full observability suite.
2. Execute the query against the isolated Stage 8B dataset using read-only credentials and verify returned schema/semantics. The isolated smoke point is not sufficient for a meaningful p95/baseline test; generate a separate controlled fixture only with explicit authorization.
3. Prove the authorized query result reaches the adapter and evaluator in a non-production environment.
4. Design and test durable deduplication and monitored alert delivery separately; these are not implemented here.

**Gate:** Stage 8C remains in progress. This code slice is not a production integration or alert-delivery claim.
