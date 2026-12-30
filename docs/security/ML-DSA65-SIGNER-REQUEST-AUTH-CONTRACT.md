# ML-DSA-65 signer request authentication contract

Status: HMAC v2 implementation and local workerd interoperability validation passed in CI on the isolated Draft PR branch. Credential overlap behavior is implemented and unit-tested. No staging secret or AWS resource has been provisioned.

## Objective

Replace the reusable bearer-only Worker-to-Lambda request with a request-bound service-authentication envelope. The Lambda must authenticate the Worker workload and bind authorization to the exact operation before invoking KMS.

This is service-to-service workload authentication. It does **not** prove the identity of the human who initiated an upstream operation. Human attribution remains the responsibility of the authenticated Cloudflare Access gateway and its append-only approval evidence.

## Required authenticated envelope

Every request, including descriptor reads, must carry:

- protocol version: `aston-signer-auth-v2`
- HMAC credential key ID: identifier for the active or explicitly accepted previous secret (distinct from the KMS signing key ID)\n- issuer: configured Worker workload identifier
- audience: exact signer service identifier
- key reference: exact configured staging KMS key ARN
- HTTP method and canonical path
- issued-at timestamp in Unix seconds, within a short configured skew window
- unique UUIDv4 request nonce
- SHA-256 digest of the exact HTTP body bytes (empty body for descriptor reads)
- HMAC-SHA-256 signature over the canonical envelope and body digest, including the credential key ID

The secret is a high-entropy service credential provisioned independently into the Worker secret store and Lambda secret store. It must never be sent in a request, logged, returned, or committed. The HMAC signature authenticates possession of the shared workload secret; it does not provide non-repudiation and must not be represented as a human signature.

## Verification order (fail closed)

1. Reject missing, duplicate, malformed, oversized, or unknown authentication headers.
2. Validate protocol version, configured issuer, audience, exact key ARN, method, and canonical path.
3. Validate timestamp freshness and UUIDv4 nonce syntax.
4. Hash the exact raw request body bytes and compare the declared digest.
5. Recompute HMAC-SHA-256 and compare in constant time.
6. Atomically consume the nonce in the durable replay store.
7. Only then parse the application payload and call KMS.
8. Return generic errors; never expose key metadata, credentials, stack traces, or AWS exception text on authentication failure.

No KMS call may occur before all checks succeed. Replays, stale requests, wrong audience/issuer/key, body mutation, path/method substitution, invalid MAC, nonce-store errors, and malformed envelopes must all fail closed.

## Replay store requirements

- Atomic conditional insert; duplicate nonce must be rejected.
- Scope nonce uniqueness to the authenticated workload and protocol version, or use globally unique UUIDv4 values with a documented collision model.
- Do not use a TTL that deletes replay evidence while an old request could still be accepted. Any retention strategy must prove the maximum acceptance window and preserve rejection for that full period.
- Table key schema and IAM permissions must be explicitly documented and tested against a real isolated staging table before claiming AWS validation.

## Rotation and operations

- Worker signs only with the active HMAC credential ID. Lambda may accept one previous credential ID/secret pair during an explicit bounded overlap window.\n- Rotation order: configure Lambda with new active plus old previous; switch Worker to new active; drain old Worker instances; remove previous credential. IDs are never reused with different material.\n- Never silently fall back to bearer-only authentication.
- Credentials are injected from secret managers, never stored in source, workflow logs, artifacts, or PR descriptions.
- Restrict ingress to the intended Worker-to-Lambda path (origin lockdown / authenticated gateway). HMAC is not a substitute for network ingress restrictions.
- Rate-limit and alert on repeated authentication failures without logging the secret or full signature.

## Required test matrix

Positive: exact valid descriptor request; exact valid sign request; credential rotation overlap; independent requests with distinct nonces.

Negative: missing/duplicate headers; wrong protocol, issuer, audience, key ARN, method, path; stale/future timestamp; malformed/reused nonce; body digest mismatch; one-byte body mutation; invalid MAC; nonce-store outage; replay race; KMS not invoked for every rejected request.

## Acceptance gates

- Implementation in both Worker bridge and Lambda verifier using identical canonicalization and test vectors.
- Deterministic cross-runtime test vectors (Node.js 22 and Cloudflare workerd); CI validates a fixed vector, body mutation, replay, and previous-key overlap in local workerd.
- Constant-time MAC comparison and raw-body digest verification.
- CI proving every negative case is rejected before KMS invocation.
- Independent security review of canonicalization, replay handling, key rotation, and ingress restrictions.
- Separate explicit approval before staging secrets, IAM, KMS, DynamoDB, Lambda, API Gateway, or Cloudflare resources are created or changed.

## Current boundary

The implementation uses request-bound HMAC v2 in the Worker bridge and Lambda verifier, including raw-body verification, explicit credential key IDs, active/previous overlap acceptance, and durable nonce consumption before KMS. CI passed the Node 22 tests and local Cloudflare workerd fixed-vector, body-mutation, replay, and rotation-overlap tests. Credential rotation has not been performed against real secret stores; ingress restrictions, real AWS/DynamoDB staging validation, and independent review remain outstanding. No staging secret or AWS resource has been provisioned, no Worker/Lambda has been deployed, and production use is not authorized. The shared HMAC secret must be provisioned separately and identically in the Worker and Lambda secret stores before any staging rehearsal.
