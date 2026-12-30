# ML-DSA-65 — API Gateway HTTP API authorizer and HMAC v2 compatibility

**Status:** Code and synthetic CI tests added on an isolated feature branch. No AWS resource is provisioned.
**Parent chain:** PR #431 technical branch, including the documentation from PR #432 and PR #433.
**Implementation branch:** `feat/ml-dsa65-http-api-authorizer-20261230`

## 1. Compatibility finding

AWS HTTP API Lambda REQUEST authorizer payloads provide request metadata such as `version`, `type`, `rawPath`, `rawQueryString`, `headers`, and `requestContext`. They do **not** include the request body.

The HTTP API Lambda proxy integration event is different: it includes `body` and `isBase64Encoded`, as well as `rawPath` and `requestContext.http.method`.

Consequently, the authorizer cannot recalculate the body SHA-256. The existing HMAC v2 format already signs the `x-aston-body-sha256` digest as one of its canonical newline-delimited fields. The authorizer verifies the HMAC over that declared digest and the request metadata. The signer integration then independently hashes the exact decoded raw body bytes and compares them to the signed digest before claiming the nonce or invoking KMS.

This preserves the existing canonical format; no HMAC v2 protocol downgrade or canonicalization change is introduced.

## 2. Canonical request contract retained

The signed canonical fields remain, in exact order:

1. `aston-signer-auth-v2`
2. Uppercase HTTP method
3. Exact URL pathname
4. HMAC credential key ID
5. ASTON issuer ID
6. Signer audience
7. Exact KMS key ARN
8. Issued-at Unix seconds
9. UUIDv4 request nonce
10. SHA-256 of exact raw body bytes

Fields are UTF-8 encoded and joined with a single LF byte. Query strings are rejected by the new authorizer because they are not included in the existing canonical string. The authorizer only permits `POST /v1/sign` and `GET /v1/descriptor`.

## 3. Body and base64 handling

The signer Lambda integration adapter decodes `body` as follows:

- `isBase64Encoded: true`: strict base64 validation followed by byte-for-byte decoding.
- `isBase64Encoded: false` or omitted: UTF-8 encoding of the event body string.
- Missing body: empty byte sequence for bodyless methods.

The Worker signer currently serializes the signer request as JSON containing ASCII-only fields (UUID, base64 payload, hexadecimal digest, algorithm name and ARN). For this request format, the non-base64 UTF-8 path round-trips the exact serialized bytes. Binary or arbitrary non-UTF-8 payloads must be carried using API Gateway's base64 representation; the signer payload itself remains separately base64-encoded inside the JSON envelope.

CI tests cover both integration representations and prove that a body mutation fails the digest check before nonce consumption.

## 4. New authorizer implementation

- `src/crypto/aws-apigateway-http-api-authorizer.ts`: verifies API Gateway HTTP API v2 REQUEST event shape, allowed route/method, no query string, Cloudflare Access JWT, and HMAC v2 signature over the declared body digest.
- `lambda/ml-dsa65-signer/src/authorizer.ts`: separate Node.js 22 Lambda entrypoint using the same HMAC and Access configuration names. It imports no AWS SDK and contains no KMS client or KMS operation.
- `lambda/ml-dsa65-signer/src/handler.ts`: signer integration remains the authority for raw-body digest verification, durable nonce claim, payload validation and KMS signing.
- The authorizer never consumes the replay nonce. The signer continues to do so after checking the real body bytes.

The CI package build emits both `handler.mjs` and `authorizer.mjs`; they are separate Lambda entrypoints and must be deployed as separate functions only after a separately approved provisioning change.

## 5. Required API Gateway configuration at future staging deployment

- HTTP API Lambda REQUEST authorizer payload format: `2.0`.
- Simple responses enabled: `enableSimpleResponses: true`.
- Authorizer result cache TTL: `0` seconds.
- One explicit authenticated route for `POST /v1/sign` and authenticated `GET /v1/descriptor`; no unauthenticated default route.
- No API mapping base-path prefix unless the Worker and signer canonical path are explicitly aligned and tested. Prefer the default execute-api hostname with the signer paths exactly as above.
- Ensure the authorizer identity-source list requires the Access JWT assertion and all nine HMAC v2 headers, or allow the authorizer to run and deny missing values. Do not enable cached authorizer decisions.
- No Lambda Function URL or alternate public invoke path.
- Authorizer execution role must not have KMS permissions. Signer execution role gets only the staging KMS key and replay-store permissions.
- API Gateway integration must use payload format `2.0`; the signer adapter validates `version: "2.0"` and handles `isBase64Encoded`.

## 6. CI proof added

- Valid Access JWT + valid HMAC v2 envelope: authorizer permits.
- Missing/forged Access JWT: authorizer denies.
- Missing/modified/stale/unknown HMAC v2 fields: authorizer denies.
- Unsupported route, method mismatch, query-string ambiguity: authorizer denies.
- JWKS outage: fail closed.
- HTTP API v2 base64 body: exact decoded bytes validate against HMAC digest.
- HTTP API v2 UTF-8 JSON body: exact encoded bytes validate against HMAC digest.
- Mutated integration body: digest validation fails before nonce claim.

All tests are synthetic CI tests. They do not prove AWS resource configuration, IAM, live API Gateway behavior, Cloudflare routing, or staging/production deployment.

## 7. Safety boundary

This change adds source, tests, package build validation, and documentation only. It creates or modifies no AWS/Cloudflare resource, API, Lambda function, IAM role, KMS key, DynamoDB table, DNS, secret, certificate, billing setting, Worker deployment, production data, or `sos-db`. No deployment is performed. The PR remains Draft and must not be merged to `main` without explicit authorization.
