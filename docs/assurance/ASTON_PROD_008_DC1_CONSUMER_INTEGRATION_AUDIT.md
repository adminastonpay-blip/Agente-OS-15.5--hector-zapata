# PROD-008 — DC-1 Consumer Integration Audit

**Status:** static audit complete; integration design gate only  
**Reviewed base:** `e48771174f40d8a99de43f6eca5409acfb5eb158`  
**Scope:** repository source and tests on the reviewed commit  
**Change class:** documentation only  
**Runtime effect:** none  
**Cloudflare effect:** none; no account, bindings, secrets, databases, buckets, or deployments accessed

## 1. Executive finding

DC-1 durable issuance is implemented as an isolated opt-in primitive and its D1 result handling is covered by passing CI tests. It is not yet part of the live decision-provenance call graph.

The current default flow still calls legacy `issueCertificate()` through `recordDecision()`. A safe integration must be explicitly selected and must not silently replace historical issuance semantics.

## 2. Verified call graph

| Entry point | Current call path | Current certificate behavior |
|---|---|---|
| `POST /v1/provenance/decide` | `handleProvenance()` → `recordDecision()` → `issueCertificate()` | Returns the legacy certificate with `LEGACY_UNVERIFIED` or `INDETERMINATE` status |
| `POST /v1/risk/underwrite` | `handleRisk()` → `recordDecision()` → `issueCertificate()` | Returns the legacy certificate and uses its decision ID in the policy |
| `GET /v1/provenance/package` | `getPackage()` | Returns the stored embedded certificate with the legacy status classifier |
| `GET /v1/provenance/certificate` | `getCertificate()` | Reads the legacy `decision_certificates` table and returns the legacy status classifier |
| DC-1 primitive | `issueDurableDecisionCertificate()` | No in-repository runtime caller was found in the reviewed default-branch search |

The `recordDecision()` function is shared by Provenance and Risk/Underwrite. Changing its default issuer would therefore affect both entry points and is not an acceptable first integration step.

## 3. Runtime authorization boundary

`src/index.ts` calls `authorizeApiRequest()` before dispatching ordinary route handlers. Non-public POST requests require a verified non-public identity with `admin` or `executor` capability, unless a more specific policy applies.

There is currently no dedicated DecisionCertificate issuance role or DC-1-specific route policy. Any new issuance entry point must define its authorization contract explicitly and add role-matrix tests. Do not infer issuance authority from a caller-supplied actor, tenant, issuer ID, or key ID.

## 4. Integration blockers to resolve before runtime changes

### DC1-INT-01 — package persistence is not fail-closed

`persistPackage()` in `src/provenance/replay.ts` catches D1 failures and continues; JOURNAL is also best-effort. `recordDecision()` can therefore return a package after its package record failed to persist.

DC-1 issuance requires a durable certificate and R2 archive, but that alone does not guarantee the associated decision package was durably committed. A DC-1 integration must define package/certificate state transitions and must not return a success response if the package cannot be durably associated with the issued certificate.

### DC1-INT-02 — retry identity is not stable across route retries

DC-1 derives its replay key from the signed decision inputs and context. The current package flow creates a fresh random `package_id` before issuance and includes it in certificate context. Repeating the same HTTP request can therefore produce a different context/replay key and bypass issuance deduplication.

Before enabling route-level retries, define a tenant-scoped idempotency key with strict input-digest conflict behavior. Do not trust a raw caller key without tenant binding, length/format validation, and canonical request-digest checks.

### DC1-INT-03 — separate durable certificate and package records

DC-1 persists issuance/outbox rows and archives the certificate in its dedicated R2 binding. Decision packages are stored separately. There is no transaction spanning both stores. The integration must define a recoverable state machine for:
- package prepared but certificate not issued;
- certificate in `ARCHIVE_PENDING`;
- certificate `ISSUED` but package association not finalized;
- retries and reconciliation without duplicate or conflicting issuance.

A certificate must not be exposed as a completed decision artifact while its required package association is unresolved.

### DC1-INT-04 — retrieval and verification composition is not wired

The independent verifier and issuer-scoped trust adapter exist as injected components. The reviewed `Env` does not compose a concrete DecisionCertificate issuer-key registry resolver and trusted timestamp verifier for these routes. The current retrieval handlers use the legacy status classifier, not the asynchronous independent verifier.

A DC-1 retrieval route must preserve `VALID`, `INVALID`, and `INDETERMINATE` distinctly and must never report `VALID` without issuer-scoped key resolution and independently verified timestamp evidence.

### DC1-INT-05 — authorization policy needs an explicit owner decision

The existing central write boundary grants ordinary writes to admin/executor identities. It does not define a dedicated certificate-issuance capability. Before adding an endpoint, specify whether DC-1 issuance is authorized by an existing privileged role or a new narrowly scoped Access role. Add positive and negative tests for Access, API key, sensor, viewer, anonymous, and cross-tenant cases.

### DC1-INT-06 — legacy compatibility must remain intact

Historical certificate rows and existing endpoints must remain readable. Existing `issueCertificate()`, AUPC semantics, replay behavior, Risk/Underwrite behavior, and certificate response shapes must not be silently rewritten. DC-1 must be opt-in and profile-discriminated.

## 5. Recommended staged implementation boundary

1. **Stage A — contract and tests:** define a DC-1 decision-package contract, tenant-scoped idempotency semantics, durable package/certificate state machine, retrieval status contract, and route authorization policy. No production resource changes.
2. **Stage B — isolated Provenance entry point:** introduce a separately named, opt-in DC-1 route or explicit versioned operation. Do not change the default `/v1/provenance/decide` path or Risk/Underwrite. Add mocked integration tests for all failure and retry states.
3. **Stage C — read/verify path:** add a tenant-scoped DC-1 retrieval/verification path using injected issuer registry and timestamp dependencies. Unknown/unavailable trust remains `INDETERMINATE`.
4. **Stage D — Risk/Underwrite decision:** assess it separately after Provenance integration evidence. No shared default switch or broad migration.
5. **Stage E — final infrastructure gate:** only in the explicitly authorized final production phase, configure and validate real signer service, KMS/HSM, D1, R2, trust registry, timestamp verifier, service bindings, and isolated staging. This audit performs none of those operations.

## 6. Acceptance criteria for the next code PR

- Legacy routes and legacy issuance tests remain unchanged and pass.
- DC-1 is selected only through an explicit versioned/opt-in path.
- Tenant-scoped idempotency returns the same completed issuance for the same request and rejects conflicting reuse.
- No success response is emitted while D1, R2, package persistence, or required association is incomplete.
- Recovery/reconciliation covers each persisted intermediate state and cannot release a quarantined or incomplete certificate.
- Independent verification returns only `VALID`, `INVALID`, or `INDETERMINATE` according to the trust evidence; missing registry/timestamp dependencies never become `VALID`.
- Authorization tests prove the selected issuance role and deny anonymous, sensor, viewer, unauthorized API-key, and cross-tenant access.
- All local tests, typecheck, security tests, CI workflows, and configuration dry-runs pass.
- No live Cloudflare or production operation occurs in this stage.

## 7. Evidence boundary

This is a bounded static source audit of the listed repository commit. It establishes source-level call paths and declared contracts only. It does not establish external API-client behavior, live D1/R2 semantics, signer service existence, KMS/HSM operation, registry/timestamp deployment, or production readiness.

**Disposition:** integration design gate identified; DC-1 remains isolated and production status remains NO-GO.
