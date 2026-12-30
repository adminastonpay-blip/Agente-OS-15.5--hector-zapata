# ASTON ML-DSA-65 isolated Lambda signer

This package is the deployment composition layer for the existing provider-neutral signer runtime.

## Runtime

- AWS Lambda Node.js 22, API Gateway HTTP API v2 or Lambda Function URL event envelope.
- AWS SDK for JavaScript v3 KMSClient and DynamoDBClient.
- Credentials come only from the Lambda execution role / default AWS credential provider chain. Static access keys are not read.
- The runtime verifies a request-bound HMAC-SHA-256 v2 envelope before returning a descriptor or signing. The signature binds protocol version, HMAC credential key ID, issuer, audience, exact KMS key ARN, HTTP method, canonical path, issued-at time, UUIDv4 nonce, and SHA-256 of the exact raw body bytes. The nonce is atomically consumed in DynamoDB before parsing the payload or invoking KMS.
- DynamoDB conditional PutItem with `attribute_not_exists(nonce)` permanently consumes each request ID before KMS is called. The nonce table must not have TTL configured: removing a tombstone would reopen replay.
- Missing/invalid Access JWT, wrong Access issuer/audience/subject, expired assertion, JWKS outage, wrong HMAC issuer/audience/key, stale timestamp, body/path/method mutation, invalid HMAC, replay, and nonce-store errors fail closed before KMS. Configuration, KMS, and DynamoDB failures fail closed. No Ed25519 or alternate-algorithm fallback.

## Required environment

- `AWS_REGION`
- `ASTON_KMS_KEY_ARN` — one exact staging ML_DSA_65 key ARN
- `ASTON_ISSUER_ID`
- `ASTON_KEY_ID`
- `ASTON_SIGNER_HMAC_KEY_ID` — active HMAC credential identifier (distinct from `ASTON_KEY_ID`, which identifies the ML-DSA signing key)
- `ASTON_SIGNER_HMAC_SECRET` — active secret, at least 32 UTF-8 bytes; provision independently in Worker and Lambda secret stores, never commit or transmit it
- `ASTON_SIGNER_HMAC_PREVIOUS_KEY_ID` and `ASTON_SIGNER_HMAC_PREVIOUS_SECRET` — optional pair for a bounded overlap rotation; both must be set together and the IDs must differ
- `ASTON_SIGNER_AUDIENCE` — exact signer service audience configured identically in Worker and Lambda
- `ASTON_NONCE_TABLE_NAME` — one exact staging nonce table with `nonce` as its partition key and no TTL expiration
- `ASTON_ACCESS_ISSUER` — exact HTTPS Cloudflare Access team issuer URL
- `ASTON_ACCESS_AUDIENCE` — exact Access application audience tag
- `ASTON_ACCESS_ALLOWED_SUBJECTS` — comma-separated exact `sub` values authorized for this signer; wildcard values are not supported

## Credential rotation (implementation; not provisioned)

1. Deploy the Lambda verifier with the new active HMAC key ID/secret and the old credential as the previous pair; this accepts both IDs.
2. Switch the Worker signer to the new active key ID/secret.
3. After all old Worker instances are drained and the overlap window is closed, remove the previous pair from Lambda.
4. Never reuse an old key ID with new secret material, and never fall back to bearer authentication. Keep the rotation audit outside source control; this PR does not create or rotate secrets.

## Build and package

Run `npm ci` in this directory to install the exact AWS SDK v3 dependency graph from the committed lockfile, then `npm run build`. The build emits `dist/handler.mjs`.

The isolated GitHub Actions workflow `ML-DSA-65 Lambda package validation` validates locked dependencies, Node.js 22 syntax, strict typecheck, built-handler fail-closed behavior, esbuild output, and a production ZIP containing the handler and AWS SDK v3 KMS/DynamoDB clients.

The ZIP is built and inspected in the ephemeral CI runner; it is not deployed or uploaded. The package is not considered production-verified by these checks.

## Explicit boundaries

This code does not create AWS resources, IAM roles, KMS keys, DynamoDB tables, Lambda functions, API Gateway routes, Cloudflare secrets, Worker bindings, or deployments. Tests use a fake DynamoDB client and do not exercise a live AWS account. They are not evidence of a real AWS signature. A separately approved staging provisioning and signing rehearsal is still required, followed by independent OpenSSL 3.5+ verification.

## Operational trade-off

Permanent replay tombstones prevent reuse indefinitely but grow with every signing request. Before production, define a retention/partitioning strategy that preserves the replay guarantee for the full lifetime of any request that could be replayed; never attach a TTL policy that silently deletes live replay-protection evidence.
