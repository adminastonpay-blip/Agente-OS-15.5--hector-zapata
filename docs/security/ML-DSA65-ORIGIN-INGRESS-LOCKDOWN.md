# ML-DSA-65 origin ingress lockdown — evidence and deployment gate

Status: **application-layer bypass test added; network-level origin lockdown NOT implemented or verified**. This document deliberately separates an authenticated request from a network-restricted origin.

## What is now enforced in code

The Lambda entrypoint validates a Cloudflare Access RS256 assertion (exact issuer, audience, subject allowlist, time claims and JWKS signature) before the request reaches the signer runtime. The signer runtime then independently requires request-bound HMAC v2 and atomically claims the authentication nonce before any KMS operation.

The new test `lambda/ml-dsa65-signer/test/origin-bypass.test.mjs` simulates a direct request to the origin that carries a valid synthetic Access JWT but does not possess the Worker HMAC credential. It asserts:
- HTTP 401;
- no nonce-store claim;
- no KMS DescribeKey, GetPublicKey or Sign call.

This is meaningful application-layer defense-in-depth. It demonstrates that possession of a valid Access assertion alone is insufficient to invoke the signer.

## What this test does NOT prove

It does not prove that the origin hostname/API Gateway/Lambda URL is unreachable from the public Internet. It also does not prove resistance to an attacker who has obtained both a valid Access assertion and the HMAC workload secret. An application-level 401 is not a network firewall.

The repository contains the Lambda package/runtime and Worker-side HMAC client, but no authoritative API Gateway, Lambda Function URL, custom-domain, VPC endpoint, security-group, Cloudflare Tunnel, or origin-firewall deployment definition for this signer. Therefore no safe, architecture-specific network policy can be applied or verified in this code-only change. Cloudflare IP allowlisting alone is not accepted as a proof: Cloudflare egress ranges are shared infrastructure and do not uniquely identify this ASTON Worker.

## Required target architecture before calling the origin blocked

Choose and provision one explicit origin-boundary design in a separately approved staging change. The selected design must make the origin accept traffic only through a cryptographically authenticated Cloudflare-to-origin path, and direct public requests must fail before Lambda execution. Candidate designs require compatibility validation against the actual Worker-to-origin path before selection:

1. **Private origin**: private API/network connectivity with a supported Cloudflare-to-private-origin connector; public API endpoint disabled.
2. **Mutual TLS origin**: custom origin hostname with a client certificate presented by the Cloudflare edge and validated by the origin gateway. Confirm that the exact Worker subrequest path traverses that edge and presents the expected certificate; do not assume ordinary Worker fetch does this.
3. **Equivalent provider-enforced origin authentication**: a documented, non-shared origin credential bound to the Cloudflare zone/service and enforced before Lambda, with rotation and direct-origin negative tests.

Do not select a design solely from a diagram. First document the actual DNS hostname, Worker fetch route, API Gateway/Function URL type, Cloudflare proxy path, certificate/token forwarding, and origin enforcement point.

## Staging acceptance tests

Before describing the boundary as protected, run against a dedicated staging endpoint:
- request directly to the origin hostname without Cloudflare path: connection/TLS/policy rejection before Lambda;
- request through the intended Cloudflare path with valid Access identity and HMAC: accepted;
- direct request with valid Access JWT but no HMAC: rejected before nonce/KMS (covered by local CI test);
- direct request with HMAC but no Access JWT: rejected before nonce/KMS;
- expired/invalid Access JWT: rejected before HMAC nonce/KMS;
- spoofed `Cf-Access-Jwt-Assertion` and forwarded client headers: rejected unless cryptographically issued by the configured Access issuer;
- origin certificate/credential rotation: old credential rejected after overlap;
- inspect gateway/Lambda logs to prove rejected direct requests never invoke Lambda or KMS.

Retain sanitized request IDs, gateway decision evidence, Lambda invocation evidence, and KMS call evidence. A test returning HTTP 401 from Lambda is not sufficient for the network-level test; the gateway must reject before Lambda invocation.

## Safety boundary

This change is code/tests/docs only. It does not create or modify Cloudflare Access applications/policies, DNS, Workers, secrets, AWS Lambda, API Gateway, custom domains, certificates, VPCs, KMS, DynamoDB, IAM, billing, production or `sos-db`. No deployment or secret rotation is authorized by this work.
