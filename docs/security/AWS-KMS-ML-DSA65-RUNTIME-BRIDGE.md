# ASTON AWS KMS ML-DSA-65 Runtime Bridge

Status: request-bound HMAC v2 with credential key IDs, active/previous overlap verification, and local Cloudflare workerd interoperability tests implemented on isolated Draft PR branches. CI passed for the current workerd test commit. This is local-runtime/code evidence only; no AWS resources, real credentials, Lambda, API Gateway, KMS key, Cloudflare secrets, bindings, or deployments have been created.

## Trust topology

1. ASTON Worker calls a fixed HTTPS signer endpoint using a request-bound HMAC-SHA-256 envelope; the shared workload secret is never transmitted.
2. The v2 envelope binds protocol version, HMAC credential key ID, Worker issuer, exact signer audience, exact staging key ARN, HTTP method/path, issued-at time, UUIDv4 nonce and SHA-256 of the exact raw body bytes. The Lambda accepts an active credential and, only during a bounded rotation window, one explicitly configured previous credential. Lambda verifies the MAC with Web Crypto, checks freshness and atomically consumes the nonce before parsing the body or invoking KMS.
3. The Lambda entrypoint independently validates the Cf-Access-Jwt-Assertion RS256 JWT against the configured Cloudflare Access issuer JWKS, exact application audience, expiry/not-before/issued-at, and an explicit subject allowlist. Missing assertions, unknown keys, invalid signatures, stale JWKS/network failures, and claim mismatches fail closed before HMAC nonce consumption or KMS. The endpoint must also be fronted by Cloudflare Access service authentication and an origin policy that prevents direct public bypass. HMAC authenticates the service workload, not a human identity or non-repudiation.
4. The AWS Lambda execution role is the only principal allowed to call DescribeKey, GetPublicKey, and Sign on one exact staging key ARN.
5. AWS KMS owns the asymmetric private key. Only public DER-SPKI and its SHA-256 fingerprint leave KMS.
6. The signer returns the signature and bound request metadata. The Worker verifies request ID, payload digest, exact key ARN, algorithm, message type, and 3309-byte signature before returning it to the DC-PQ issuer.

The Worker has no AWS access key, AWS SDK credential, private key, KMS administrative permission, or key-export path. The Ed25519 SafetyApprover token remains a separate human-authorization mechanism and is never used as a DC-PQ signing fallback.

## Frozen signing profile

- KMS KeySpec: ML_DSA_65
- KMS KeyUsage: SIGN_VERIFY
- Signing algorithm: ML_DSA_SHAKE_256
- MessageType: RAW
- Payload length: 1..4096 bytes
- Expected signature length: 3309 bytes
- Exact canonical payload: UTF-8 bytes of the domain separator ASTON:DecisionCertificate:DC-PQ followed by NUL, then canonical JSON certificate body.

## HTTP protocol

- GET /v1/descriptor: HMAC-v2-authenticated public metadata; validates key state, spec, usage, signing algorithm and public SPKI fingerprint.
- POST /v1/sign: HMAC-v2-authenticated request with UUIDv4 request ID, base64 payload, SHA-256 payload digest, exact key ARN, algorithm and RAW mode.
- Rejections for wrong issuer/audience/key, stale timestamp, invalid MAC, altered body, path/method substitution, replay or nonce-store outage must happen before KMS. Tests spy on KMS to assert zero calls for invalid requests.
- Signer atomically claims request ID in a durable nonce store before invoking KMS. A duplicate claim returns 409. The nonce store must be a durable conditional-write implementation (for example DynamoDB with no TTL deletion of replay tombstones); in-memory Lambda state is not acceptable.
- Response binds the same request ID, payload digest, key ARN, algorithm and message type to the base64 signature.
- All non-2xx responses, timeouts, malformed JSON, metadata mismatch, replay, digest mismatch, malformed signature or KMS exception reject issuance. There is no alternate algorithm and no Ed25519 fallback.

## AWS workload implementation contract

The repository code exposes a provider-neutral KMS port and handler for deterministic tests. The deployment adapter must use AWS SDK for JavaScript v3 @aws-sdk/client-kms commands with Lambda execution-role credentials (no static keys). The nonce-store implementation must use an atomic conditional write with expiry. Neither deployment dependency's resources are provisioned by this PR.

Minimum IAM for the Lambda role, scoped to the one staging key ARN:
- kms:DescribeKey
- kms:GetPublicKey
- kms:Sign

Do not grant key creation, key policy mutation, deletion, disable/enable, grants, wildcard resources, or private-key export. Key creation and policy administration require a separate operator role and approval.

## Independent OpenSSL 3.5+ verification

For the first real artifact, preserve the exact certificate JSON, public SPKI DER, expected SHA-256 fingerprint, and signature. Run:

```sh
openssl version
node scripts/verify-aston-dcpq-openssl.mjs ./evidence/first-real-dcpq-artifact.json
node scripts/verify-aston-dcpq-openssl.mjs ./evidence/first-real-dcpq-artifact.json --tamper-payload
```

The verifier requires OpenSSL 3.5+ with FIPS 204 ML-DSA-65 support. It reconstructs the same domain-separated canonical bytes, imports public DER-SPKI, checks the 3309-byte signature and fingerprint, then invokes openssl pkeyutl -verify. The positive run must pass and the tampered-payload run must reject. Record exact OpenSSL build/provider details. This verifier runs separately from the signer workload and must not share its code path.

## Staging authorization gate (not yet requested)

Before any real AWS call, request explicit approval for:
1. Create one staging KMS asymmetric key (ML_DSA_65, SIGN_VERIFY) in an agreed AWS account/Region, including exact key policy and designated key administrator.
2. Create a dedicated Lambda execution role with only the three KMS actions above, scoped to that key ARN.
3. Create a minimal signer Lambda and authenticated HTTPS ingress, with origin lockdown and service-auth secret stored in AWS/Cloudflare secret stores.
4. Create the durable nonce store with conditional writes and no TTL-based deletion of replay tombstones.
5. Configure staging-only Worker endpoint/secret and deploy only the dedicated staging Worker.
6. Run one real signing rehearsal and independent OpenSSL verification; no production resources or deployments.

No permission for any of these actions is implied by authorization to implement and test code.

## Cloudflare Access ingress configuration (not provisioned)

The Lambda requires ASTON_ACCESS_ISSUER, ASTON_ACCESS_AUDIENCE, and ASTON_ACCESS_ALLOWED_SUBJECTS. The allowed subjects are exact comma-separated JWT sub values; there is no wildcard or email-domain fallback. JWKS are fetched from the issuer /cdn-cgi/access/certs endpoint, cached only for a bounded Cache-Control/configured interval (maximum five minutes), and never accepted stale after expiry or fetch failure. The assertion is independent from HMAC workload authentication and does not establish human approval attribution. CI uses generated ephemeral RSA keys and synthetic JWTs only. No Access application, policy, secret, origin restriction, or deployed ingress has been configured or verified.

## HMAC configuration (not provisioned)

The Lambda expects `ASTON_SIGNER_HMAC_KEY_ID`, `ASTON_SIGNER_HMAC_SECRET` (at least 32 UTF-8 bytes), and `ASTON_SIGNER_AUDIENCE`. An optional previous credential is configured only as the complete pair `ASTON_SIGNER_HMAC_PREVIOUS_KEY_ID` and `ASTON_SIGNER_HMAC_PREVIOUS_SECRET`. The Worker signs only with the active credential; Lambda accepts the previous one only during an explicit overlap window. The secret is never placed in source, PR text, CI variables, or request headers. No secret has been created or changed. Local workerd tests verify the v2 fixed vector and overlap acceptance; this is not a deployed Cloudflare or AWS integration test.
