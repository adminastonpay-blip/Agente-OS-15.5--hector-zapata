# ML-DSA-65 — origin topology inventory and enforcement decision gate

**Status:** Static repository inventory complete; deployed signer origin topology remains **UNKNOWN**. No network restriction is claimed or implemented.
**Parent:** PR #431, branch `feat/ml-dsa65-origin-ingress-lockdown-20261230`.
**Scope:** Documentation and evidence gate only.

## 1. Confirmed from source

- `src/crypto/aws-kms-ml-dsa65-remote-signer.ts` accepts an HTTPS `endpoint` as an injected configuration value. It creates requests to `/v1/descriptor` and `/v1/sign`, signs each request with request-bound HMAC v2, and rejects redirects.
- The inspected repository source does not identify the concrete endpoint value or its deployed hostname.
- `lambda/ml-dsa65-signer/src/handler.ts` composes the Lambda handler for an API Gateway HTTP API v2 / Lambda Function URL event envelope. This is event compatibility, not evidence of which AWS ingress is deployed.
- The Lambda package README and implementation plan explicitly leave AWS resource provisioning and deployment out of scope.
- The current tracked `wrangler.toml` identifies the primary Worker and sets `workers_dev = true`; it does not declare an explicit route or custom domain for the signer. The ML-DSA signer endpoint is not established by this Wrangler file.
- The Worker-side signer module is a reusable client, but the inspected code does not establish a live binding or deployed route that instantiates it with a real endpoint.

## 2. Related historical evidence — not current live verification

The read-only inventory `docs/assurance/ASTON_WORKER_ENDPOINT_EXPOSURE_INVENTORY_2026-12-08.md` records that the primary and staging Wrangler configurations had `workers_dev = true` and no explicit routes/custom domains in those files. It explicitly says this is static evidence, not proof of current reachability.

The read-only Cloudflare review `docs/assurance/ASTON_CLOUDFLARE_WORKER_CREDENTIAL_AND_ACCESS_REVIEW_2026-12-08.md` records a deployed primary Worker with its workers.dev subdomain enabled at the time of that inspection, and identifies a staging naming mismatch. These dated findings must be refreshed by an authorized read-only operator before any current-state claim or change.

## 3. Missing facts required to choose an origin boundary

The following are not established by the current signer source or package configuration:

1. Exact deployed signer URL/hostname and its authoritative source (Worker secret/var, deployment parameter, or other configuration).
2. Whether the deployed AWS ingress is API Gateway REST/HTTP API, Lambda Function URL, custom domain, private API, or another gateway.
3. AWS account/region/resource identifiers and the exact stage/route mapping (do not place secrets in this document).
4. Whether Cloudflare Worker `fetch()` reaches the origin directly, through a proxied hostname, through a Tunnel/private connector, or through another service.
5. The exact point where network-level origin authentication is enforced, and evidence that it rejects requests before Lambda invocation.
6. Current DNS, Cloudflare Access application/policy, certificate, origin-pull, VPC and firewall state.

Until these facts are established, do not choose an implementation based on assumptions and do not modify `workers_dev`, routes, DNS, Access, API Gateway, Function URL, certificates, VPC, IAM, or security groups.

## 4. Decision gate

After the actual topology is supplied and independently checked, compare only supported designs for that exact path:

- **Private origin/network path:** use only if the deployed Cloudflare-to-origin path supports the required private connectivity and the public endpoint can be disabled without breaking existing clients.
- **Mutual TLS / authenticated origin pull:** use only if the exact Worker subrequest traverses the configured Cloudflare edge path and the origin gateway validates the client identity before Lambda. Do not assume an ordinary Worker `fetch()` automatically presents an origin-pull certificate.
- **Provider-enforced, non-shared origin credential:** use only if it is cryptographically bound to the intended service/zone, enforced at the gateway before Lambda, independently rotatable, and not merely a shared Cloudflare IP allowlist.

Shared Cloudflare egress IP ranges alone are not unique identity for this ASTON Worker and are not accepted as the sole control.

## 5. Required staging proof

A dedicated, isolated staging endpoint must demonstrate all of the following:

- Direct request to the origin hostname is rejected at network/gateway layer before Lambda invocation.
- The intended Cloudflare path succeeds with valid Access identity and HMAC workload authentication.
- Requests with forged Access headers, missing/invalid Access JWT, missing/invalid HMAC, replayed nonce, or expired credentials are rejected.
- Gateway logs show the direct-origin rejection; Lambda invocation evidence shows no invocation for that request; KMS telemetry shows no operation.
- Credential/certificate rotation is tested, including rejection of the retired credential after the overlap period.
- Evidence is retained with sanitized request IDs and timestamps.

A Lambda HTTP 401 is application-layer rejection only; it does not satisfy the network-level origin-lockdown gate.

## 6. Current disposition

| Control | Status |
|---|---|
| Access JWT verification in Lambda code | Implemented; synthetic CI tests |
| Worker HMAC v2 request authentication | Implemented; synthetic CI tests |
| Direct request without HMAC rejected before nonce/KMS | CI-tested in PR #431 |
| Exact deployed signer endpoint topology | **UNKNOWN** |
| Network-level origin restriction | **NOT IMPLEMENTED / NOT VERIFIED** |
| Staging direct-origin negative test before Lambda | **NOT RUN** |
| Production origin protection | **NOT CLAIMED** |

## 7. Safety boundary

This PR adds documentation only. It creates or changes no AWS or Cloudflare resource, DNS, route, Access policy, secret, certificate, Worker, Lambda, API Gateway, Function URL, IAM, KMS, DynamoDB, billing, production data, or `sos-db`. It does not deploy or merge to `main`.

**Required next input:** the actual deployed signer origin URL (hostname only; no path tokens, query credentials, or secrets) and confirmation of whether it is API Gateway or Lambda Function URL. If the endpoint is not yet provisioned, state that explicitly; the correct next action is to design the staging ingress before provisioning, not to invent a lock-down policy.
