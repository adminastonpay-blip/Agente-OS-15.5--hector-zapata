# ASSURANCE-01 — Evidence-to-Operation Binding

**Status:** branch-only implementation in progress; trace-correlation slice committed, not locally executed or production evidence.
**Base:** `main` at `8b1e607c1e2fb8076980869e9b24f6f2016b451e`.
**Branch:** `feat/assurance-01-evidence-operation-binding`.
**Gate:** NO-GO remains active. No deployment, binding changes, migrations, or production writes.

## 1. Source inspection findings

Inspected on the base commit:

- `src/routes/proof.ts`: authenticated tenant/actor are sent to the private `AUPC_PROOF_SOURCE`; the source record supplies operation, Control Gate, SafetyInterlock, approval state, execution state, adapter receipt digest and evidence digest. The issuer signs this trusted record and persists through `AUPC_RECEIPTS`.
- `src/core/attestation.ts`: canonical JSON, SHA-256 and Ed25519 envelope signing. The envelope explicitly says transparency is `not_submitted`; this signature is not an external timestamp or independent trust anchor.
- `src/core/safety-approver-token.ts`: existing Ed25519 JWT verifier binds issuer, audience, approver role, expiry, tenant, approval ID and exact action digest.
- `src/observability/request-span.ts`: W3C trace context is generated for each request and emitted as bounded telemetry. It is currently not passed into `handleProofIssue` or persisted in the proof-source record.
- `src/do/aupc-receipt-store.ts`: tenant-partitioned Durable Object store enforces unique (tenant, operation), idempotent same-digest replay, conflict on changed source digest, and immutable rows.
- `tests/proof-issue.test.mts`: covers signing, idempotency, changed-source conflict, tenant partitioning and missing approval/source/storage fail-closed behavior. Its current approval fixture is only the string `verified`; it does not prove a signed JWT at this route boundary.
- `tests/p1/full-integration.test.mts`: an existing local Wrangler/Miniflare integration exercises ControlGate -> Ed25519 approver JWT -> D1 adapter -> AUPC -> independent verifier with ephemeral test keys. Its own comments correctly limit the result to local synthetic trust; it does not establish real-human Access/MFA, production trust registry/timestamp, or external production side effects.

## 2. Gap statement

There are two related but distinct paths:

1. The P1 local integration path already proves an end-to-end synthetic approval and evidence flow under its local test harness.
2. The reusable `/v1/proof/issue` route does not yet bind the request's trusted W3C trace context and currently trusts a source assertion `human_approval: "verified"` without receiving/re-verifying the underlying approver JWT at this route boundary.

Do not claim these paths are equivalent. The durable receipt store is tenant isolated and immutable, but those properties alone do not establish operation-to-trace or approval-token provenance.

## 3. Proposed additive signed payload contract

Keep the outer attestation envelope at its existing Ed25519 format so historic envelope verification remains compatible. Version the AUPC payload independently as `1.1.0`; retain read support for existing `1.0.0` receipts.

The trusted proof-source response for a new receipt must include:

- `correlation.trace_id`: 32 lowercase hexadecimal characters.
- `correlation.request_span_id`: 16 lowercase hexadecimal characters.
- `correlation.operation_span_id`: 16 lowercase hexadecimal characters.
- `approval.approval_id`: stable approval record ID.
- `approval.action_digest`: SHA-256 digest matching the governed action.
- `approval.token`: short-lived Ed25519 SafetyApprover JWT, delivered only over the private service binding and never copied into logs or the public receipt.
- Existing authoritative tenant, actor, operation, authority, policy, ControlGate, SafetyInterlock, execution, adapter receipt and evidence fields.

The issuer must call the existing `verifySafetyApproverToken` with the configured public key and expected `approval_id`, authenticated `tenant_id`, and exact `action_digest`. The token must be valid at issuance time. The signed receipt stores only the verified claims needed for attribution (approver subject, approval ID, action digest, issuer, issued/expiry times and token JTI) plus a digest of the token; never store the bearer JWT itself.

The signed payload binds:

```json
{
  "schema_version": "1.1.0",
  "correlation": {
    "trace_id": "32-lowercase-hex",
    "request_span_id": "16-lowercase-hex",
    "operation_span_id": "16-lowercase-hex"
  },
  "governance": {
    "control_gate": "allowed",
    "safety_interlock": "allowed",
    "approval_required": true,
    "human_approval": "verified_ed25519_jwt",
    "approval": {
      "approval_id": "approval-id",
      "approver_subject": "human-approver",
      "action_digest": "64-lowercase-hex",
      "issuer": "configured-issuer",
      "issued_at": "UTC timestamp",
      "expires_at": "UTC timestamp",
      "jti": "unique-token-id",
      "token_digest": "64-lowercase-hex"
    }
  },
  "execution": {
    "state": "executed",
    "outcome": "succeeded",
    "adapter_receipt_digest": "64-lowercase-hex"
  }
}
```

The above is a shape illustration, not an accepted runtime payload yet. Field validation and exact claims mapping must be implemented against the existing JWT verifier before a receipt can be issued.

For `approval_required=false`, encode `human_approval: "not_required"` and omit approval claims. For `approval_required=true`, absence, invalid signature, expired token, issuer/audience mismatch, tenant mismatch, approval mismatch, role mismatch or action-digest mismatch must deny issuance. A source string saying `verified` is not sufficient.

For executed operations, require the trusted adapter receipt digest and a terminal outcome. A simulation must remain explicitly `simulated`; it must never be relabelled executed. Missing or ambiguous execution evidence cannot produce an evidence package claiming success.

## 4. Verification and compatibility

- Update the AUPC receipt store validator to accept payload versions `1.0.0` and `1.1.0`, with strict per-version shape validation.
- Update AUPC verifier and offline SDK consumers to preserve historical `1.0.0` support and validate the required `1.1.0` correlation/approval fields.
- A verifier must return `INDETERMINATE` if the evidence profile requires trace or approval provenance and any required record is missing or cannot be independently checked.
- The signature establishes integrity and signer possession only. It does not prove that an external adapter's claim is true; external execution evidence needs an independently verifiable receipt/source.
- Timestamp/transparency remains a separate check. An envelope with `anchor_status: not_submitted` cannot be described as externally anchored.

## 5. Required local tests

Run the existing focused suites and add adversarial tests for:

1. valid source record + valid Ed25519 approver JWT + trace correlation -> signed 1.1.0 receipt;
2. missing/invalid/expired JWT -> issuance denied;
3. wrong issuer, audience, role, tenant, approval ID or action digest -> issuance denied;
4. trace ID/span malformed, zero-valued, or substituted -> issuance denied or verification `INDETERMINATE`;
5. receipt payload alteration -> signature invalid;
6. same tenant + operation + same source digest -> exact original receipt returned;
7. same tenant + operation + changed source digest -> conflict, no overwrite;
8. same operation ID in distinct tenants -> isolated durable records;
9. Miniflare persistence across Worker/DO restart;
10. missing timestamp/trust/evidence dependency -> `INDETERMINATE`, never `VALID`;
11. offline SDK verification with test trust roots independent from the issuer code path.

Expected commands include `npm run check`, `npm run test:proof`, `npm run test:observability`, and the existing P1 integration test command. Record actual command output and environment. Do not infer success from workflow status alone.

## 6. Scope and stop conditions

This branch is additive. Do not edit `main`, Wrangler production bindings, secrets, D1/DO migrations, Shopify, production services, or external trust providers. Do not deploy. Do not merge. If a source contract or consumer cannot be reconciled without changing a prior invariant, stop and document the conflict.

ASSURANCE-01 remains **NOT VALIDATED / NO-GO** until code, automated adversarial tests, local persistence/restart tests, independent verifier checks and human review all pass.


## 7. Implementation progress — trace correlation slice

Committed on the feature branch:

- `src/index.ts` now passes the request-scoped W3C `TraceContext` into the AUPC issuer.
- `src/routes/proof.ts` forwards the trace ID and request span ID to the private proof-source lookup.
- When trace context is present, the issuer requires the trusted source response to echo the exact correlation tuple; missing, malformed, or mismatched correlation is rejected with `409 proof_trace_correlation_missing_or_mismatched`.
- The signed payload carries `schema_version: 1.1.0` and the trace/request-span tuple. Calls without trace context retain the historical 1.0.0 payload path for compatibility.
- `src/core/aupc-verifier.ts` accepts both payload profiles. A 1.1.0 receipt without a valid trace/span tuple returns `INDETERMINATE / operation_correlation_unavailable`; it cannot become `VALID` through signature and timestamp checks alone.
- `tests/aupc-verifier.test.mts` now covers a signed 1.1.0 receipt with correlation and the missing-correlation INDETERMINATE outcome.
- `tests/proof-issue.test.mts` now includes positive signature/correlation coverage and a mismatch fail-closed case.

This slice does **not** yet prove that the production proof-source service persists or independently binds the correlation tuple to the operation. The production source is a private service binding and no implementation for it is present in the inspected repository; the local P1 proof source is test-only. The route therefore fails closed unless the configured trusted source returns the exact tuple.

The signed approval JWT is also not yet re-verified at the reusable proof-issuer boundary. The existing route still consumes the source's `human_approval` assertion; this is a remaining critical acceptance gap and must be closed before review/validation. No local test command was executed in this environment because no repository checkout/terminal execution session is available through the connected GitHub interface. GitHub CI has not yet been triggered for this branch.

**Current result:** trace propagation and signed payload binding implemented in branch; end-to-end source persistence, JWT provenance, Miniflare restart/tamper/tenant tests, and CI remain pending. NO-GO.


## 8. Durable-store compatibility slice — 2026-12-14

Committed on this feature branch:

- The proof-source record validator now narrows the optional correlation object before reading its fields, avoiding unsafe property access on an untrusted `unknown` value.
- The SQLite Durable Object claim validator now accepts historical payloads without a payload-level version and explicit `1.0.0` payloads, and accepts `1.1.0` only when both W3C trace ID and request-span ID are present and correctly formatted. The outer attestation envelope remains `1.0.0`.
- The Miniflare worker fixture now includes a positive 1.1.0 durable-claim case and a malformed-correlation rejection case.

The worker fixture is source code only; it has **not** been executed in this run. No local checkout/terminal or test runner was available through the connected GitHub interface, so TypeScript checks, `test:proof`, `test:observability`, and Miniflare restart tests remain unverified. No CI was triggered.

Repository comparison at the end of this run reports this branch as **11 commits ahead and 70 commits behind `main`**, with merge base `8b1e607c1e2fb8076980869e9b24f6f2016b451e`. Do not open a PR or merge this branch until its drift is reconciled against current `main` and the test suite is run. No rebase, merge, deployment, secret change, binding change, migration, or Shopify change was performed.
