# ASTON OS 15.5 — Etapa 3 DC-PQ End-to-End Gap

**Date:** 2027-01-02  
**Status:** Evidence-based implementation gate; not a production-readiness declaration.  
**Scope:** Connect the existing governance, execution, AUPC and ML-DSA-65 trust components without changing the established ASTON OS 15.5 architecture.

## 1. Verified baseline on `main`

The GitHub Actions run for merge commit `7189e9e5e5cf834b23daf6f7b0f51204bf24bfcd` passed the Etapa 3 P1 full integration and governance jobs. The current P1 integration test exercises:

1. Authenticated test identity resolution.
2. ControlGate D1-write authorization.
3. SafetyInterlock policy evaluation and signed human approval.
4. D1 action execution and read-back evidence.
5. AUPC receipt issuance and storage.
6. Independent AUPC Ed25519 receipt and synthetic test timestamp verification.
7. Replay, modified action, invalid signature, expired permit and wrong-tenant permit rejection.

Separate Miniflare CI jobs also pass for the AUPC receipt SQLite Durable Object and its tenant-partitioned lookup/claim behavior.

These are valid test results for the implemented P1 / AUPC path. They do **not** prove production ML-DSA-65 issuance.

## 2. DC-PQ integration gap found in source

The following boundaries are distinct on `main`:

- `src/provenance/decision-certificate-dc-pq.ts` creates an ephemeral ML-DSA-65 key in process. Its own module documentation says production must replace this key owner with a durable KMS/HSM signer.
- `src/crypto/aws-kms-ml-dsa65-signer.ts` defines an AWS KMS adapter over an injected KMS API. It validates the exact key ARN, enabled `ML_DSA_65` / `SIGN_VERIFY` profile, signing algorithm, RAW payload and 3309-byte signature.
- `src/crypto/ml-dsa65-signer-contract.ts` defines the durable signer capability.
- `src/provenance/durable-decision-certificate.ts` implements durable **DC-1 / Ed25519** issuance, not DC-PQ.
- `src/routes/provenance.ts` exposes `POST /v1/provenance/decide/durable` and explicitly returns `crypto_profile: "DC-1"`. No production DC-PQ issuance route is wired there.
- `src/types.ts` has the DC-1 signer binding but no dedicated ML-DSA-65 signer binding.
- `tests/p1/full-integration.test.mts` ends at independently verified AUPC Ed25519 evidence. It does not issue or independently verify a durable ML-DSA-65 DecisionCertificate.

**Conclusion:** the governance-to-AUPC path is integrated and tested in the local P1 harness. The final link from that governed execution evidence to a durable, independently verifiable DC-PQ DecisionCertificate is not yet implemented on `main`.

## 3. Required implementation sequence

### 3.1 Define the DC-PQ runtime boundary
- Add a dedicated private signer service binding for ML-DSA-65; do not overload the DC-1 Ed25519 binding.
- Pin issuer ID, immutable key-generation ID, exact AWS KMS key ARN, profile and public-key fingerprint from operator-controlled configuration / registry.
- Reject aliases, wrong key spec, disabled keys, algorithm substitution, malformed signatures and descriptor drift.
- Never expose private key material to the Worker.

### 3.2 Durable DC-PQ issuance
- Canonicalize and domain-separate the DC-PQ certificate payload.
- Bind the authenticated tenant and actor to the same governed operation and AUPC evidence digest.
- Enforce idempotency per tenant and request identity.
- Persist authoritative issuance state and outbox before release.
- Archive and read back the exact certificate digest before returning it.
- Quarantine inconsistent or partially finalized records.
- Do not fall back to DC-1, Ed25519, ECDSA or ephemeral signing on any error.

### 3.3 Governance and evidence composition
- Invoke issuance only after ControlGate and SafetyInterlock have authorized the exact action and the execution adapter has produced read-back evidence.
- Preserve tenant identity across policy decision, operation, AUPC receipt, certificate, registry lookup and archive key.
- AUPC must bind the final certificate digest (or a deterministic certificate evidence reference) without circular hashing.
- The independent verifier must resolve the issuer/key from the authoritative registry and require independently verified timestamp evidence.
- Any missing binding, registry result, timestamp, signer response, D1 write or archive verification must produce denial / `INDETERMINATE`, never `VALID`.

## 4. Required E2E acceptance tests

The new integration suite must run in GitHub Actions on a compatible Linux runner and demonstrate:

1. **Positive path:** authenticated tenant → ControlGate → SafetyInterlock → exact-action human approval (when policy requires it) → execution/read-back evidence → AUPC → durable DC-PQ certificate → independent verifier returns `VALID`.
2. **Tenant isolation:** tenant A cannot retrieve, verify as its own, replay or influence tenant B's receipt, certificate, key registry record or archive object.
3. **Policy denial:** SafetyInterlock deny / pending approval cannot reach the signer.
4. **Signer fail-closed:** missing binding, KMS unavailable, wrong key ARN, wrong algorithm, malformed signature and altered signature never release a certificate.
5. **Durability fail-closed:** D1 write failure, idempotency conflict, R2 unavailable, archive digest mismatch and finalization failure never return `ISSUED`.
6. **Verifier fail-closed:** unknown/revoked key, tenant mismatch, missing/invalid timestamp, certificate tampering and registry outage return `INVALID` or `INDETERMINATE` as specified.
7. **No downgrade:** all DC-PQ failures remain denied; no silent DC-1 or ephemeral fallback.

## 5. Safety boundaries

- This document changes no runtime code, bindings, secrets, AWS resources, Cloudflare resources or deployment configuration.
- No live AWS KMS validation is claimed. The real account/key/region, signer service and independent registry/timestamp configuration remain external prerequisites.
- No direct edits to `main`; implementation must be delivered as separately reviewed PRs.
- No merge or deployment without explicit authorization.
- Existing DC-1 compatibility route remains unchanged while DC-PQ is built and validated as an explicit profile.

## 6. Next implementation unit

Implement the isolated durable DC-PQ issuance primitive and its contract tests first. Only after that passes should the route composition and full P1-to-DC-PQ integration harness be added. This avoids wiring an unproven signer directly into the production request path.
