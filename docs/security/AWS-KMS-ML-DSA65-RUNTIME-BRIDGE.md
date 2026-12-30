# ASTON AWS KMS ML-DSA-65 Runtime Bridge

Status: Worker-side request-bound HMAC signer and provider-neutral Lambda verifier implemented on the isolated Draft PR branch; CI validation is pending. This is code-level evidence only. No AWS resources, credentials, Lambda, API Gateway, KMS key, Cloudflare secrets, bindings, or deployments have been created.

## Trust topology

1. ASTON Worker calls a fixed HTTPS signer endpoint using a request-bound HMAC-SHA-256 envelope; the shared workload secret is never transmitted.
2. The envelope binds protocol version, Worker issuer, exact signer audience, exact staging key ARN, HTTP method/path, issued-at time, UUIDv4 nonce and SHA-256 of the exact raw body bytes. Lambda verifies the MAC with Web Crypto, checks freshness and atomically consumes the nonce before parsing the body or invoking KMS.
3. The endpoint must be fronted by Cloudflare Access service authentication and an origin policy that prevents direct public bypass. HMAC authenticates the service workload, not a human identity or non-repudiation.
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

- GET /v1/descriptor: HMAC-authenticated public metadata; validates key state, spec, usage, signing algorithm and public SPKI fingerprint.
- POST /v1/sign: HMAC-authenticated request with UUIDv4 request ID, base64 payload, SHA-256 payload digest, exact key ARN, algorithm and RAW mode.
- Rejections for wrong issuer/audience/key, stale timestamp, invalid MAC, altered body, path/method substitution, replay or nonce-store outage must happen before KMS. Tests spy on KMS to assert zero calls for invalid requests.
- Signer atomically claims request ID in a durable nonce store before invoking KMS. A duplicate claim returns 409. The nonce store must be a durable conditional-write implementation (for example DynamoDB with TTL); in-memory Lambda state is not acceptable.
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

## HMAC configuration (not provisioned)

The Lambda expects `ASTON_SIGNER_HMAC_SECRET` (at least 32 UTF-8 bytes) and `ASTON_SIGNER_AUDIENCE`; the Worker receives the same secret independently through its secret binding, plus its configured issuer, audience and exact key ARN. The secret is never placed in source, PR text, CI variables, or request headers. Credential rotation overlap and live Cloudflare Workers runtime vectors remain pending; no secret has been created or changed.
