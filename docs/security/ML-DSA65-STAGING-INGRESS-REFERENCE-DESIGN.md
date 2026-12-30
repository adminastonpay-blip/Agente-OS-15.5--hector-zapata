# ML-DSA-65 — staging ingress reference design and provisioning gate

**Status:** Proposed reference architecture only. No AWS/Cloudflare resource exists or is created by this change.
**Parent chain:** PR #431 → PR #432 (merged into the #431 feature branch).
**Branch:** `feat/ml-dsa65-staging-ingress-design-20261230`

## 1. Decision proposed for staging

Use **Amazon API Gateway HTTP API** as the single public ingress for the dedicated staging signer, with a **separate Lambda REQUEST authorizer** in front of the signer Lambda integration.

Do not use a direct Lambda Function URL for the staging signer. Do not expose the signer Lambda through a second route or invoke URL.

This is a design recommendation, not a claim that API Gateway or any staging resource has been provisioned. It requires explicit approval and a compatibility review before implementation.

## 2. Request path

```text
ASTON Cloudflare Worker
  |
  | HTTPS + Cloudflare Access JWT + request-bound HMAC v2
  v
API Gateway HTTP API (staging only)
  |
  | REQUEST authorizer runs before integration
  v
Dedicated ingress-authorizer Lambda
  |  - verify Access JWT signature, issuer, audience, subject and time claims
  |  - verify request-bound HMAC v2 over the exact canonical request
  |  - no KMS permissions; no signer-key access
  |  - reject malformed, missing, expired or invalid credentials
  |
  | allow only after both identity and workload proof pass
  v
ML-DSA-65 signer Lambda integration
  |  - retain independent HMAC/nonce/replay validation as defense in depth
  |  - enforce tenant, issuer, key and payload constraints
  |  - call KMS only after all checks and durable nonce claim succeed
  v
AWS KMS ML-DSA-65 key
```

The authorizer is itself a Lambda invocation. The security claim is therefore precise: unauthenticated/direct requests must be rejected **before the signer Lambda integration and before any KMS operation**. Do not describe this as a private network endpoint unless a separate private connectivity design is actually provisioned and proven.

## 3. Required boundaries

- One dedicated staging API and one explicit route, such as `POST /v1/sign`; descriptor access must be separately authenticated or included in the same authorizer policy.
- Authorizer and signer are separate functions with separate execution roles.
- Authorizer role: only the minimum permissions needed for its runtime and read-only credential/JWKS access. **No KMS permissions.**
- Signer role: least-privilege access to the one staging KMS key and the staging replay store only.
- No public Lambda Function URL on either function.
- No wildcard route, unauthenticated default route, alternate invoke path, or production resource reuse.
- Cloudflare Access JWT and HMAC v2 remain independent controls. Access JWT alone is insufficient.
- Never trust caller-supplied identity headers unless the JWT signature and claims are verified.
- No shared Cloudflare egress IP allowlist as the sole identity control.
- No secret, private key, token, or credential value in source control, PR text, logs, or this design.

## 4. Authorizer contract

The authorizer must:

1. Verify the Access JWT cryptographically against the configured issuer JWKS; enforce exact issuer, audience, allowed subject, `exp`, `nbf`, and bounded `iat`.
2. Verify HMAC v2 using the configured active key ID and secret, with an explicit bounded overlap for rotation if required.
3. Bind the HMAC to method, path, timestamp, nonce, body digest, and key ID according to the existing canonical request contract. Do not invent a second canonicalization format.
4. Reject unknown key IDs, stale timestamps, malformed signatures, body-digest mismatches, and invalid claims with a deny result.
5. Fail closed on JWKS, configuration, or verification errors. No stale-key fallback and no downgrade.
6. Return only the minimum authorization context required by the signer. Never return credentials or raw JWT material.
7. Have no KMS client, KMS IAM permission, or code path that can call KMS.

The signer continues its own request-authentication and durable nonce/replay checks. The authorizer must not consume the nonce unless the current signer replay design is deliberately refactored and separately tested; otherwise duplicate nonce claims would reject valid requests.

## 5. Staging proof before acceptance

Use synthetic credentials and a dedicated staging key. Capture sanitized request IDs and timestamps.

| Probe | Expected result |
|---|---|
| Direct API request without Access JWT | Denied by authorizer; signer Lambda not invoked; KMS calls = 0 |
| Direct API request with forged Access header | Denied; signer Lambda not invoked; KMS calls = 0 |
| Valid Access JWT but missing HMAC | Denied by authorizer; signer Lambda not invoked; KMS calls = 0 |
| Valid JWT with invalid/expired HMAC | Denied by authorizer; signer Lambda not invoked; KMS calls = 0 |
| Valid JWT and HMAC through intended Worker path | Authorizer permits; signer enforces nonce and payload policy |
| Replayed valid request | Signer rejects replay; KMS calls = 0 |
| Valid request with signer/KMS dependency failure | Fail closed; no certificate/signature success response |
| Retired HMAC key after rotation overlap | Denied; no signer invocation |

Evidence must include API Gateway authorizer decision/log, signer Lambda invocation evidence, and KMS operation evidence. A 401 generated inside the signer Lambda is not proof that the authorizer gate worked.

## 6. Implementation gates

Do not provision anything until all are checked:

- [ ] Confirm Cloudflare Worker can call the selected API Gateway HTTP API endpoint using the existing HMAC v2 canonical request contract.
- [ ] Confirm the REQUEST authorizer receives the exact raw request body needed to verify the body digest, including payload-size and base64 handling.
- [ ] Confirm API Gateway payload format/version and authorizer identity-source configuration.
- [ ] Define separate staging authorizer and signer Lambda packages/handlers, with pinned dependencies and tests.
- [ ] Define exact least-privilege IAM roles and staging-only KMS/replay-store resource identifiers.
- [ ] Define throttling, request-size limits, timeout budgets, log redaction, and alarm thresholds.
- [ ] Verify no Lambda Function URL or alternate public invocation path exists.
- [ ] Obtain explicit user approval for AWS resource creation, IAM, KMS, DynamoDB, API Gateway, billing, and deployment actions.

## 7. Out of scope / safety

This document creates no AWS or Cloudflare resource and changes no DNS, Access policy, Worker, Lambda, API Gateway, Function URL, IAM role, KMS key, DynamoDB table, certificate, secret, billing setting, production data, or `sos-db`. It does not deploy, rotate credentials, or merge to `main`.

## 8. Current disposition

- Access JWT verifier in existing signer code: **implemented; synthetic CI-tested**.
- Worker HMAC v2: **implemented; synthetic CI-tested**.
- Direct-origin request lacking HMAC: **rejected by signer handler in CI before nonce/KMS**, but the signer Lambda is invoked in that test.
- Proposed pre-signer authorizer boundary: **design only; not implemented**.
- Staging endpoint: **does not exist**.
- Network-private origin: **not designed or verified**.
- Production origin protection: **not claimed**.
