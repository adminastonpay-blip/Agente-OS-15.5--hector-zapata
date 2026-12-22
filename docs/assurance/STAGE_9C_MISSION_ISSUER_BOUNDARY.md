# Stage 9C — Mission Issuer Boundary

**Status:** source-level boundary verified; trusted issuer and operational signing are **NOT IMPLEMENTED / NOT VALIDATED**.

## Scope

This change records and tests the boundary between the existing Recovery verifier and a future independently controlled mission-token issuer. It does not create a signer, route, service binding, secret, key, KMS resource, or deployment.

## Evidence from the repository

- `src/core/token-issuer.ts` implements token construction and validates an already-resolved Access identity, the `RECOVERY_ADMIN` role, tenant equality, HTTPS origin allowlisting, mission digest, bounded expiry, and fresh UUIDv4 JTI.
- `src/core/mission-token.ts` verifies Ed25519 JWTs using the out-of-band `MISSION_TOKEN_PUBLIC_KEY`.
- `src/workflows/recovery.ts` verifies the token and mission binding before ControlGate/replay consumption and subsequent workflow steps.
- `src/core/signature-adapter.ts` defines an injected `RemoteKmsEd25519Client` contract and adapter. It does not include a cloud KMS SDK client, credential integration, key-version resolver, rotation mechanism, or production factory.
- Existing `tests/token-issuer.test.mts` uses ephemeral Ed25519 keys. `tests/recovery-e2e.test.mts` uses a mock KMS client; these prove software contracts only, not real KMS custody.
- The production source tree has no `new TokenIssuer(...)` or `new KmsSignatureProvider(...)` construction site. Wrangler declares the Recovery Workflow, not a trusted issuer service.

## Required before issuer integration

1. Select and approve the managed KMS/HSM provider and non-exportable Ed25519 key custody.
2. Implement a narrowly scoped signing client/factory with explicit key identity and version, least-privilege authorization, timeout, retry, and audit behavior.
3. Connect only to an independently authenticated server-side identity source; derive actor and tenant from that identity, never request fields.
4. Provision the matching raw Ed25519 public key out-of-band to the isolated Recovery verifier.
5. Prove key correspondence with a non-production test vector and negative tests.
6. Demonstrate end-to-end issuance → verification → tenant/mission binding → single-use JTI consumption → retry with a fresh JTI in isolated staging.
7. Establish rotation/revocation and incident response before production acceptance.

## Fail-closed boundary

No private key may enter source, GitHub variables, browser/client storage, request logs, or the Recovery Worker. No arbitrary-claims signing endpoint is permitted. A missing KMS client, key, public-key configuration, issuer authorization, replay guard, or required persistence must deny the operation. No production queue consumer or Recovery execution path is activated by this change.

## Explicit non-claims

Passing this contract test does not prove a real KMS/HSM exists, a trusted external issuer does not exist, any secret is provisioned, Cloudflare bindings are live, Recovery can run end-to-end, or production is ready. External systems were not queried.
