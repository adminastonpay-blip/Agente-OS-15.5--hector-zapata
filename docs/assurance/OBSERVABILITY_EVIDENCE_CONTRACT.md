# ASTON Assurance & Observability — Evidence Contract

Status: design baseline / implementation gate  
Target: ASTON OS 15.5  
Base: `main` at `94f7619466990b2821abfd8b75190ac36f4081d9`

## Scope and safety boundary

This change records the next implementation contract only. It does not change Worker behavior, D1 schemas, Durable Object storage, Cloudflare bindings, secrets, deployments, or production resources. Runtime implementation must be delivered in separate, reviewable increments after the storage contract and compatibility tests are agreed.

## Verified baseline

The current code already provides:

- W3C `traceparent` parsing and generated `trace_id` / `span_id` values in `src/observability/request-span.ts`.
- Bounded route labels and privacy-safe request telemetry (no body, query, credential, IP, tenant, or actor fields).
- Child operation spans in `src/observability/operation-span.ts`, currently limited to D1 health and audit verification operations.
- Deterministic health and anomaly evaluators in `src/observability/health-evaluator.ts` and `src/observability/anomaly-detector.ts`.
- Private read-only D1 health and audit verification endpoints.
- A dedicated `test:observability` command covering seven test files.

The latest observed `main` commit has eight completed GitHub Actions workflows with conclusion `success`, including Cloudflare CI, Observability Anomaly Tests, Secret Leak Scan, Dependency Vulnerability Audit, Supply Chain Assurance, Scorecard, and both P1 governance workflows. This is CI evidence for that commit, not proof of live production configuration or telemetry ingestion.

## Confirmed gap

The health and audit verification endpoints return a SHA-256 digest over an evidence object, but explicitly label it:

`ephemeral_sha256_fingerprint_not_persisted_or_signed`

The digest is therefore a response fingerprint, not a durable receipt, signature, timestamp, or independently verifiable historical record.

The evaluators accept already-aggregated metric windows. Their unit tests prove deterministic classification and anomaly detection, but do not prove that production telemetry is collected, retained, selected into windows, and fed to those evaluators.

## Target evidence envelope

Every persisted operational evidence record must bind, at minimum:

- schema/version identifier;
- `trace_id`, request `span_id`, and child `operation_id`;
- bounded operation name and outcome;
- observed time and measured duration;
- dependency or component identifier;
- result classification and evaluator version (when an evaluation is involved);
- digest of the canonical evidence payload;
- tenant scope enforced by the storage boundary, never accepted from caller-supplied query/body fields.

Do not store request bodies, prompts, credentials, authorization headers, raw IP addresses, or raw actor identifiers in telemetry or evidence envelopes. Do not put tenant identifiers into global Analytics Engine dimensions. Tenant isolation belongs in the authoritative storage access boundary.

## Required behavior

1. **Correlation:** request and child-operation records share one trace identifier and preserve parent/child span relationships.
2. **Canonical integrity:** the same canonical payload produces the same digest; changing any bound field changes the digest.
3. **Append-only history:** persisted evidence is immutable. Corrections are new linked records, never in-place rewrites.
4. **Read-only verification:** verification endpoints do not append records as a side effect of GET.
5. **Fail-closed claims:** if durable evidence cannot be committed or verified, the API must not claim that evidence is durable, signed, anchored, or verified.
6. **Telemetry isolation:** Analytics Engine or logging sink failure must not alter unrelated business responses. This best-effort rule must not be confused with durable evidence persistence.
7. **Privacy:** tests must prove that sensitive request and identity values do not appear in emitted logs, metric dimensions, or API responses.
8. **Bounded cardinality:** operation, outcome, dependency, and route labels come from closed allow-lists.

## Implementation sequence

### Slice A — contract and characterization
- Preserve current request and operation span schemas.
- Add tests for trace correlation and canonical evidence serialization.
- Record current compatibility fixtures before changing any producer or consumer.

### Slice B — durable evidence adapter
- Select an existing authoritative append-only store only after its current schema, tenant partitioning, retention, and failure semantics are verified.
- Add a narrow adapter with explicit append and verify operations.
- Do not introduce a broad schema reset, bulk migration, new staging Worker, or production binding change in this slice.

### Slice C — producer integration
- Integrate one low-risk operational producer first.
- Keep existing response fields and current digest guarantee unchanged until durable persistence is proven.
- Add negative tests for unavailable storage, cross-tenant access, duplicate/replayed writes, and tampered evidence.

### Slice D — metrics-to-evaluator path
- Document the authoritative source of metric windows, freshness rules, minimum sample count, and tenant scope.
- Add an integration test proving that real collected aggregates reach the existing health/anomaly evaluators.
- Missing, stale, malformed, or insufficient data must remain `unknown`, never be reported healthy.

## Acceptance gate

This stage is not complete until:

- all existing `test:observability` tests remain green;
- new correlation, integrity, privacy, tenant-isolation, replay, and failure-mode tests pass;
- the metrics-to-evaluator integration is demonstrated against a real configured source or a faithful integration fixture;
- durable evidence can be independently read and verified after a Worker restart;
- no production deployment or infrastructure mutation occurs without separate explicit approval.

## Explicit non-goals

- No claim of SLSA L3, signed evidence, external timestamp anchoring, or production readiness from a SHA-256 digest alone.
- No use of Analytics Engine as the authoritative evidence ledger.
- No change to current D1 production schema in this design slice.
- No change to existing routes, security policy, or customer-facing behavior.


## Storage architecture refinement — preserve semantic boundaries

Repository inspection confirmed that `SafetyInterlock` already owns a tenant-scoped SQLite audit chain in Durable Object storage:

- `audit_events` is append-only, with UPDATE/DELETE rejection triggers and a unique `(tenant, previous_hash)` constraint.
- `/audit/verify` verifies a tenant's local hash chain.
- `AUDIT_ARCHIVE` plus `OTS_VERIFIER` support external checkpoint verification when configured; the code returns unavailable rather than claiming successful external verification when dependencies are missing.
- `AupcReceiptStore` is a separate immutable signed-receipt store and must not be repurposed for generic telemetry.

**Important design correction:** do not append every request/operation span or metric sample to `audit_events`. That would mix high-volume, best-effort observability with security/audit events, increase Durable Object SQLite write pressure and storage growth, and make audit semantics less clear. Keep Analytics Engine/logs as the telemetry path. Use the existing SafetyInterlock chain only for bounded, security-relevant evidence such as policy/approval outcomes and explicitly selected incident or evaluation summaries. If durable operational evidence is needed, persist bounded aggregate/incident records at a controlled cadence, with explicit idempotency, size limits, tenant authorization, and retention/anchoring policy.

The existing audit chain is a strong reuse candidate, not a blanket evidence sink. Before integration, verify its actual Durable Object instance/tenant routing, caller authorization at the service boundary, payload size/depth constraints, retention behavior, write-failure semantics, and restart/restore behavior. The presence of a tenant column and chain verifier alone does not prove all of those controls.

### Performance and reliability constraints

- Never add synchronous durable writes to every request's hot path solely to improve telemetry completeness.
- Keep metric dimensions low-cardinality and non-identifying; do not use tenant or actor identifiers as global Analytics Engine dimensions.
- Prefer periodic/threshold-triggered aggregates and incident snapshots over per-span persistence.
- Bound serialized payload bytes, nesting depth, field count, and string lengths before hashing or storing.
- Make duplicate submissions idempotent using a stable evidence identifier; conflicting reuse must fail closed.
- Verification must be read-only and bounded by pagination/maximum event count to avoid unbounded reads.
- Storage/anchor unavailability must be visible as unavailable/indeterminate; never silently downgrade a required durable-evidence guarantee.

These constraints supersede any interpretation of the target envelope as requiring persistence of every telemetry span.
