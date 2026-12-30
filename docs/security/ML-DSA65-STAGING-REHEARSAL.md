# ML-DSA-65 isolated staging rehearsal

Status: CODE-LEVEL AUTHORIZATION FIX PREPARED; runtime AWS signer bridge and independent-verifier handoff remain blocking. Worker integration tests use mocked Access JWKS, approval token signing, rate-limit DO, and registry DO; they are not staging or AWS evidence.

## Safety boundary

- Target only a dedicated staging Worker and a dedicated `ML_DSA65_KEY_REGISTRY` Durable Object namespace.
- Do not use `main`, production Worker bindings, `sos-db`, production D1/R2, or production credentials.
- Keep PRs #416 and #417 Draft. No merge or deploy is authorized by this runbook.
- The ML-DSA-65 private key is generated and retained by AWS KMS. Never export it, store it in Cloudflare, GitHub, CI variables, a file, or chat.
- AWS credentials must come from the AWS Lambda execution role (or equivalent workload identity), never long-lived access-key variables.
- The Ed25519 SafetyApprover JWT key is a separate, existing human-authorization mechanism. It is not a DC-PQ signing key and must never be used to sign or verify DC-PQ certificates.

## Blocking implementation prerequisites

1. Add a reviewed runtime bridge from the staging Worker to a dedicated AWS signer workload (for example, a Lambda behind an authenticated HTTPS endpoint). The current PRs provide the KMS adapter contract and key-lifecycle gateway, but do not wire a DC-PQ issuance route to a real AWS SDK client.
2. Wire the #416 issue → register/activate → resolve → verify orchestration into that staging route. The current #417 routes manage registry lifecycle; they do not invoke the #416 issuance composition.
3. Add a separately operated FIPS 204 verifier, e.g. OpenSSL 3.5+ ML-DSA-65, consuming the exact canonical bytes and public SPKI. The in-repo WebCrypto verifier is not independent evidence.
4. Define an authenticated signer service contract, endpoint, request/response schema, timeout, request replay protection, and Cloudflare-to-AWS authentication. Do not invent or set an undocumented Worker secret until that contract exists.
5. The central API authorization gate now has explicit POST rules for ML-DSA-65 approve (Cloudflare Access + `approver`), commit (Cloudflare Access + `issuer_admin`), and resolve (Cloudflare Access + `issuer_admin`, `approver`, or `issuer_auditor`). Full Worker-pipeline tests exercise the authentication, rate-limit, central authorization, route, and registry boundaries. No broad `admin`/`executor` workaround is used.
6. The dedicated staging Durable Object binding remains only in `wrangler.staging.toml`; production and Preview bindings were removed from `wrangler.toml`. No namespace has been provisioned or deployed by this change.

## Ed25519 human-approval boundary (explicit)

`SafetyApproverToken` uses Ed25519 (`EdDSA`) only to issue and verify a short-lived, 90-second, action-bound human-approval JWT after Cloudflare Access authenticates the approver. Its claims bind the human subject, tenant, approval reference, and command digest. This token is an authorization artifact; it is not a Decision Certificate, not a DC-PQ signature, and not a substitute for ML-DSA-65.

The DC-PQ certificate signature is exclusively ML-DSA-65 from the dedicated AWS KMS `ML_DSA_65` `SIGN_VERIFY` key. No Ed25519 fallback or downgrade is permitted for DC-PQ issuance or verification. The Ed25519 token key and ML-DSA-65 KMS key have separate purposes, custody, identifiers, and verification paths.

The `ML_DSA65_KEY_REGISTRY` Durable Object binding is configured only in `wrangler.staging.toml` for this stage. It is intentionally absent from production and Preview bindings in `wrangler.toml`. The class export declaration may remain for compatibility, but without a production binding the production Worker cannot access the registry through `env.ML_DSA65_KEY_REGISTRY`.

## AWS setup checklist

### KMS key (staging only)

- Create one asymmetric KMS key with `KeySpec=ML_DSA_65`, `KeyUsage=SIGN_VERIFY`.
- Confirm `KeyState=Enabled` and `SigningAlgorithms` includes `ML_DSA_SHAKE_256`.
- Use a full key ARN, not an alias, in the signer workload configuration.
- Use `MessageType=RAW`; the current adapter rejects payloads above 4096 bytes.
- Obtain the public SPKI via `GetPublicKey`; pin its SHA-256 fingerprint. Public material may leave KMS; private material may not.
- Confirm ML-DSA-65 is available in the selected account/Region before provisioning.

### IAM execution role

Attach a dedicated role only to the signer workload. KMS permissions must be limited to the single staging key ARN:

- `kms:DescribeKey`
- `kms:GetPublicKey`
- `kms:Sign`

Do not grant `kms:*`, `kms:CreateKey`, `kms:PutKeyPolicy`, `kms:ScheduleKeyDeletion`, `kms:DisableKey`, `kms:EnableKey`, `kms:CreateGrant`, or broad wildcard key resources to the signer role. Key creation and policy administration belong to a separate administrator, not the runtime signer.

### Signer workload configuration

Non-secret configuration (exact variable names are for the signer workload, not the Cloudflare Worker):

- `AWS_REGION`
- `AWS_KMS_KEY_ARN`
- `ASTON_ISSUER_ID`
- `ASTON_KEY_ID`
- `ASTON_TENANT_ID` (if the signer service pins a single test tenant)

No `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, or private-key export. Use the Lambda execution role credentials provider. Keep request authentication material in the workload's secret store only if the selected bridge requires it.

## Cloudflare staging checklist

### Worker configuration

- Deploy target must be a dedicated staging Worker using `wrangler.staging.toml`, with `DEPLOY_PROFILE=staging`.
- `ML_DSA65_KEY_REGISTRY`: dedicated staging Durable Object binding, with its own namespace/storage lifecycle. Do not point it at another registry.
- `ACCESS_TEAM_DOMAIN`: Cloudflare Access team slug/domain used by the existing JWT verifier.
- `ACCESS_AUD`: audience of the staging Access application.
- `SAFETY_APPROVER_TOKEN_SIGNING_KEY_PKCS8_B64URL`: existing Ed25519 PKCS#8 private key for short-lived SafetyApprover JWTs; Worker secret only. Separate from ML-DSA-65.
- `SAFETY_APPROVER_TOKEN_PUBLIC_KEY_B64URL`: matching raw Ed25519 public key, base64url.
- `SAFETY_APPROVER_TOKEN_ISSUER`: fixed issuer identifier for the SafetyApprover JWT.
- Configure Access JWT custom claims: `custom.tenant`, `custom.roles`, `custom.clearance`.

Do not configure AWS access keys or an ML-DSA private key in Cloudflare. Do not invent a signer URL/token variable: the ML-DSA runtime bridge is not yet implemented in these PRs.

### Two-person identities

Use two different Access identities in the same isolated test tenant. Do not grant either identity broad `admin` or `executor`; the route-specific central authorization policy now supports the narrow roles:

- Identity A: `issuer_admin` only for key commit operations.
- Identity B: `approver` only for approval operations.

The identities must have different stable `email` subjects. Do not assign both roles to one person or share sessions. A read-only test identity may receive `issuer_auditor`; resolution is read-only. The append-only registry stores deterministic SHA-256-derived opaque `access:<hex>` actor references rather than raw email subjects, and binds the requester and approver references independently.

## Rehearsal sequence (after blockers are closed)

1. Record PR SHAs, staging Worker name, Access AUD, KMS key ARN, signer build digest, verifier version, and start time. Do not record secrets.
2. Confirm the Worker is staging-only and the registry namespace is empty or has an explicitly recorded baseline.
3. Call `DescribeKey` and `GetPublicKey` using the signer execution role. Assert exact ARN, `ML_DSA_65`, `SIGN_VERIFY`, enabled state, `ML_DSA_SHAKE_256`, SPKI parse, and fingerprint.
4. As Identity B, approve registration for the exact tenant/issuer/key/fingerprint and command digest.
5. As Identity A, commit registration. Confirm durable event append and read-back.
6. As Identity B, approve activation. As Identity A, commit activation. Confirm active status and exact fingerprint.
7. Issue one DC-PQ certificate through the AWS KMS signer with `RAW` mode. Record only certificate, public SPKI, signature, digest, and KMS request metadata; never private material.
8. Verify the exact signed bytes with the independent OpenSSL 3.5+ ML-DSA-65 verifier. Separately run the in-repo verifier and compare outcomes.
9. Negative tests: modified payload, modified signature, wrong tenant, wrong issuer/key, wrong fingerprint, expired/replayed approval, self-approval, unregistered/revoked key, KMS timeout, registry outage, verifier unavailable. Every dependency failure must be `INDETERMINATE` or a hard rejection; never fall back to Ed25519 or return `VALID`.
10. Preserve logs, command digests, event hashes, fingerprints, test outputs, and cleanup evidence. Remove only uniquely prefixed synthetic staging records; preserve baseline and prior evidence.

## Go / No-Go criteria

GO only when all prerequisites are implemented, the actual AWS KMS signature is 3309 bytes, the independent FIPS 204 verifier returns valid for the untouched artifact and rejects altered artifacts, two-person controls pass, and all outage cases fail closed.

NO-GO if any private key appears outside KMS, either human role is shared, the signer bridge is unauthenticated, the verifier is the same implementation/path as the signer, an Ed25519 fallback exists for DC-PQ, the public-key fingerprint changes, or a dependency failure is treated as valid.

## Evidence classification

- CI green on #416/#417: CI-tested only.
- Real KMS call: provider-integrated staging evidence.
- OpenSSL verification: independently verified cryptographic artifact (record exact OpenSSL build/provider).
- Full rehearsal: staging-validated only; never production-verified.
