# ASTON OS 15.5 — Stage 8C Analytics Engine Adapter Contract

**Status:** implementation slice — CI/review pending  
**Base:** `8d15dcf4332daa001abd1aca887283a642c9c075`  
**Scope:** read-only Workers Analytics Engine SQL API query and strict conversion of aggregate rows into the existing deterministic anomaly pipeline.

## Existing telemetry mapping

The existing request-span writer emits:

- `blob1`: bounded route template.
- `blob2`: bounded HTTP method.
- `blob3`: outcome (`success`, `redirect`, `client_error`, `server_error`).
- `blob4`: bounded deployment profile.
- `double1`: request duration in milliseconds.
- `double2`: HTTP status code.
- `_sample_interval`: Analytics Engine sample weight.

The SQL API automatically applies sample weights to supported aggregates such as `count()` and `SUM(...)`. The p95 uses `quantileExactWeighted` with `_sample_interval` explicitly. The error-rate contract is **server errors / represented requests**; 4xx responses are not counted as server errors.

## Query contract

`buildAnalyticsEngineMetricsQuery` builds a plain-text SQL body for `POST /accounts/{account_id}/analytics_engine/sql` (Workers Analytics Engine SQL API). This endpoint uses the dataset name directly as the table identifier, e.g. `FROM "aston_stage8b_isolated_20261221"`; it does not use the separate Analytics SQL API's `events.analyticsEngine.<dataset>` qualified name.

The query is account-scoped by the caller's Account Analytics Read authorization. It limits the range to six completed one-minute buckets and returns only `window_start_s`, `sample_count`, `error_count`, and `p95_latency_ms`. Dataset identifiers are validated before quoting. Time bounds are derived only from a validated integer epoch and formatted as UTC SQL datetime literals. The query uses `toStartOfInterval`, `count()`, conditional `SUM(if(...))`, and `quantileExactWeighted`.

## Adapter trust and quality behavior

- The caller remains responsible for authentication, Account Analytics Read authorization, query execution and supplying the scope fingerprint.
- The scope fingerprint is not an authorization credential. It must be a lowercase SHA-256 fingerprint for the exact authorized metric scope; no raw tenant, actor, route, request or customer identifier is accepted.
- The adapter accepts at most six rows, validates numeric bounds, rejects duplicate/misaligned/out-of-range windows and rejects invalid p95 values.
- Only immediately contiguous, sufficiently sampled baseline windows are passed to the evaluator. Missing/sparse baseline windows shorten the baseline; they are not silently replaced with fabricated zero history.
- A missing current bucket becomes a zero-sample current window, which the existing evaluator classifies as unknown/insufficient samples.
- A query failure or malformed response must be surfaced by the caller as unavailable/unknown. It must never be converted into a healthy evaluation.

## Live read-only validation (2026-12-21)

- Cloudflare's Workers Analytics Engine SQL API accepted the query against the isolated Stage 8B dataset.
- The API returned the expected four-column aggregate schema: `window_start_s UInt32`, `sample_count UInt64`, `error_count UInt64`, and `p95_latency_ms Float64`.
- The query returned zero aggregate rows because the only manual one-shot row in the selected interval has `blob3 = 'isolated'`, not one of the four request outcome values. This is expected and intentionally not treated as request traffic.
- A separate bounded read confirmed the one-shot event remains present in the isolated dataset with `blob1=aston_stage8b_smoke`, `blob2=manual_one_shot`, `blob3=isolated`, `double1=1`, and `index1=stage8b-smoke`.
- This validates authenticated read/query execution and SQL syntax/schema only. It does not provide a representative request metric, baseline, production freshness or p95 acceptance result.

## What this proves — and does not prove

Unit tests cover fixture-to-evaluator mapping, window boundaries, error definition, weighted p95 field and fail-unknown behavior. The live read-only query proves the API can query the isolated dataset and returns the expected aggregate column types.

This does **not** prove a representative live request metric reaches the evaluator, current production ingestion/freshness, production data correctness, durable alert storage, alert delivery, or operator response. No API token was created or changed; no Worker, dataset, binding, D1, R2, secret, account setting or production deployment was modified. R2 remains out of scope.

## Required next evidence

1. CI passes for the adapter and full observability suite.
2. With explicit authorization, create a representative synthetic request-span event in a separate isolated dataset and verify non-zero aggregate output and evaluator classification.
3. Prove a scheduled or event-driven caller can query, authenticate/authorize its scope and pass results to the evaluator in a non-production environment.
4. Design and test durable alert deduplication and monitored alert delivery separately; these are not implemented here.

**Gate:** Stage 8C remains in progress. This code slice is not a production integration or alert-delivery claim.
