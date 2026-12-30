# ML-DSA-65 Lambda Runtime and Durable Nonce Plan

Status: Draft implementation plan. No AWS resources or deployments are created by this change.

## Objective

Turn the provider-neutral signer handler already present in ASTON into an executable, isolated AWS Lambda workload and provide a durable, atomic replay guard. Preserve the existing Worker-to-signer HTTP contract.

## Frozen cryptographic profile

- AWS KMS KeySpec: `ML_DSA_65`
- KeyUsage: `SIGN_VERIFY`
- Signing algorithm: `ML_DSA_SHAKE_256`
- MessageType: `RAW`
- Signature length: 3309 bytes
- Payload: exact domain-separated canonical decision-certificate bytes
- Private key: remains inside AWS KMS; never export or copy it

## Implementation sequence

1. **Lambda entrypoint**
   - Use AWS SDK for JavaScript v3 with Lambda execution-role credentials only.
   - Read configuration from environment variables and validate it at cold start.
   - Construct the narrow KMS adapter and provider-neutral HTTP handler.
   - Normalize supported Lambda Function URL / API Gateway HTTP API v2 events into Web Request objects and serialize Response status, headers, and body back to the Lambda response format.
   - Reject unsupported event shapes and methods; never expose stack traces or credentials.

2. **Durable nonce store**
   - Use DynamoDB conditional writes keyed by signer scope and UUIDv4 request ID.
   - Use an atomic condition that only permits first insertion; a duplicate must return replay rejection.
   - Store expiry for TTL cleanup, but rely on conditional writes—not TTL timing—for replay safety.
   - Fail closed on throttling, timeout, conditional-write ambiguity, or storage outage.
   - Do not use in-memory state as a replay defense.

3. **Least-privilege contract**
   - KMS role permissions limited to `kms:DescribeKey`, `kms:GetPublicKey`, and `kms:Sign` on one exact staging key ARN.
   - DynamoDB permissions limited to the exact nonce table and required conditional item write.
   - No key administration, wildcard resources, static access keys, private-key export, or production permissions.

4. **Tests**
   - Lambda event normalization and malformed-event rejection.
   - First nonce claim succeeds; concurrent duplicate claim has exactly one winner.
   - Expired item cleanup semantics do not permit duplicate claims while an item remains.
   - DynamoDB conditional failure, timeout, and service errors fail closed.
   - KMS key profile mismatch, invalid signature response, and KMS outage fail closed.
   - No alternate algorithm or Ed25519 fallback.

## Acceptance gates

- Typecheck and focused unit/integration tests pass in CI.
- The Lambda package is buildable without provisioning AWS resources.
- Test doubles validate event mapping, command mapping, atomic nonce semantics, and failure behavior.
- Evidence explicitly remains **CI-tested / mocked** until an independently approved staging exercise uses a real KMS key and a separate OpenSSL 3.5+ verifier.

## Explicitly out of scope

This plan does not authorize or perform AWS account access, KMS key creation, IAM role creation, Lambda or API Gateway deployment, DynamoDB table creation, Cloudflare secret/binding changes, Worker deployment, or production changes. Each requires separate explicit approval.
