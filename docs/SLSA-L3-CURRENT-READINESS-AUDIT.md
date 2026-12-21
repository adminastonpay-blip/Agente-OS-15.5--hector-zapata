# ASTON OS — SLSA Build L3 Readiness Audit

**Audit date:** 2026-12-06  
**Repository:** `adminastonpay-blip/agente-OS-15.5-hector-zapata`  
**Audited ref:** `main`  
**Audited commit:** `a9f5d3f9e8aa2a4f7c6481d2b94efe83e8011c54`  
**Result:** L3 not demonstrated; no SLSA level is claimed by this audit.  
**Scope:** read-only inspection of repository tree, workflow definitions, package metadata, governance files and CI run summaries. No production resources, secrets, deployment settings or application runtime were changed.

## 1. Executive finding

ASTON has useful supply-chain controls, but the inspected repository does not yet demonstrate a complete SLSA Build L3 release path. The current supply-chain workflow produces an SPDX SBOM and checksum as a GitHub Actions artifact. The inspected workflows do not generate and publish SLSA provenance for a named release artifact, and no release-specific provenance bundle plus independent verification result was evidenced in this audit.

The green CI runs are evidence that selected checks passed for the audited commit; they are not, by themselves, evidence of SLSA Build L3.

## 2. Verified positive controls

- Audited `main` commit: `a9f5d3f9e8aa2a4f7c6481d2b94efe83e8011c54`.
- Five workflow runs associated with that push were observed completed successfully: Dependency Vulnerability Audit, Secret Leak Scan, ASTON Supply Chain Assurance, Scorecard supply-chain security, and Cloudflare CI.
- `.github/workflows/supply-chain-assurance.yml` uses a pinned SHA for checkout, setup-node and upload-artifact; runs `npm ci --ignore-scripts`; runs `npm audit --audit-level=moderate`; generates SPDX SBOM; validates its structure; computes SHA-256; and uploads SBOM plus checksum as a 30-day Actions artifact.
- Root `package-lock.json` exists (lockfileVersion 3); `package.json` is marked `UNLICENSED`.
- `.github/CODEOWNERS` exists and routes selected sensitive paths to `@adminastonpay-blip`.
- `cloudflare-ci.yml` uses dry-run validation commands; this audit did not perform or authorize a deployment.

## 3. Blocking gaps for a defensible L3 claim

| Control | Observed state | Required evidence |
|---|---|---|
| Release artifact boundary | No dedicated release/provenance workflow found in `.github/workflows/` | Name and build a versioned release artifact with immutable digest |
| SLSA provenance | No generation step found in inspected release workflows | SLSA provenance v1 with source, builder, workflow, invocation and artifact digest |
| Trusted build platform | No separately governed reusable build workflow evidenced | Independently reviewed reusable workflow pinned by immutable commit SHA; caller cannot inject build steps |
| Build isolation | GitHub-hosted runners are used in CI, but L3 isolation boundary was not established | Evidence of ephemeral isolated execution and no persistence between builds |
| Signing identity | Scorecard has `id-token: write`; no release provenance attestation identity was evidenced | OIDC-backed attestation from approved builder, with identity and issuer policy |
| SBOM binding | SPDX SBOM and checksum are uploaded as ordinary workflow artifacts | Attest exact SBOM and bind its digest to the exact release artifact |
| Independent verification | Existing project has application/evidence verifiers, but no release provenance policy gate was found | Verify signature, issuer, repository, source ref, workflow identity, predicate and artifact digest outside the producing workflow |
| Retention/distribution | SBOM artifact retention is 30 days; no release bundle distribution was found | Retain release artifact, provenance, SBOM, checksums and verification report together |
| Workflow immutability | Some workflows pin actions by SHA; Scorecard and OTS workflow still use mutable version tags in the audited `main` snapshot | Pin third-party actions to reviewed full commit SHAs and review updates |
| Ownership coverage | CODEOWNERS covers selected paths only | Extend reviewed ownership to all build/release workflow and policy paths; enforce branch protections in repository settings |

## 4. Important repository-documentation drift

The existing `docs/ASTON-STRICT-GOVERNANCE-SLSA3.md` contains observations that no longer match the audited tree:
- It says the repository is private; the IP strategy file records that it is publicly readable.
- It says no root `package-lock.json` exists; the audited tree contains one.
- It says no CODEOWNERS exists; `.github/CODEOWNERS` exists.
- It describes the old private-repository GitHub Free attestation constraint without reflecting the current public repository posture.

These are documentation corrections to make after owner review. This audit does not alter the existing governance document or licensing posture.

## 5. Recommended implementation sequence

1. Confirm the intended release artifact and release boundary; do not use a dry-run bundle as a release artifact.
2. Select a maintained trusted builder/reusable workflow compatible with the repository's public visibility and current GitHub plan. Review its source, permissions, pin and isolation guarantees before adoption.
3. Add a dedicated release workflow on a protected release tag. Build once, compute immutable artifact digests, generate SLSA provenance v1 and an SBOM for the exact dependency graph.
4. Attest the SBOM and bind it to the release artifact. Use short-lived OIDC identity; do not create or store long-lived signing private keys in repository secrets.
5. Add an independent verification job or external verifier that fails closed on wrong issuer, repository, workflow, source ref, commit, digest, predicate or missing evidence.
6. Test with a non-production test release; retain the artifact, provenance bundle, SBOM, digest manifest, workflow logs and verifier output.
7. Only after all required L3 requirements are independently evidenced, update the public claim. Until then, state “SLSA L3 readiness work in progress; not achieved.”

## 6. Scope and safety constraints

- No ASTON OS 15.5 migration or application architecture changes.
- No changes to production Cloudflare resources, Workers, VPC permissions, secrets, tokens, DNS or deployments.
- No Shopify publication or production release.
- No root license or licensing change; the repository's proprietary/IP posture requires owner/legal review.
- No merge performed. This is an audit record for review, not a certification or conformance assessment by an accredited third party.

## 7. Acceptance criteria for the next engineering change

- A release artifact has a stable name, version and SHA-256 digest.
- Provenance is generated by the approved trusted builder and identifies the exact source commit and workflow.
- The provenance signature and identity verify independently.
- The SBOM is generated from the exact locked dependency graph and cryptographically bound to the same release.
- A negative test proves that altered artifact bytes, an untrusted workflow identity, wrong source ref or mismatched digest are rejected.
- Evidence is retained and the release gate blocks on missing or invalid attestations.

**Conclusion:** ASTON has a useful SBOM and CI foundation, but Build L3 remains unproven. The next change should be a narrowly scoped, separately reviewed release-attestation pipeline—not a migration or a rewrite of the working ASTON OS runtime.


## 8. Current-state revalidation — 2026-12-20

**Audited ref:** `main`  
**Workflow file SHA:** `c98d1166c8406c4fd72aeb764362ea02e063ca08`  
**Method:** read-only inspection of the current workflow, current README, SLSA governance documents, IP strategy evidence notes, and repository metadata. No production resources, secrets, deployments, release tags, or runtime settings were changed.

### 8.1 Controls currently present

The current `.github/workflows/supply-chain-assurance.yml` provides:

- SHA-pinned `actions/checkout`, `actions/setup-node`, `actions/upload-artifact`, and SLSA reusable workflow/verification actions.
- `npm ci --ignore-scripts`, `npm audit --audit-level=moderate`, SPDX SBOM generation and structural/license-metadata validation.
- Wrangler Worker bundle generation with `--dry-run`; no deploy command is used as a production deployment.
- SHA-256 manifests for the SBOM and Worker dry-run bundle.
- Upload of build evidence with 30-day artifact retention.
- A separate reusable attestation job with OIDC identity and a separate independent verification job.
- Verifier policy explicitly configured as SLSA spec `1.2`, policy `level: 2`, with required signatures, expected repository/branch, trusted-builder allowlist, and signer identity.

The README accurately describes this configured workflow as policy level 2 and explicitly disclaims a complete Build L3 claim.

### 8.2 SLSA level disposition

**Current demonstrated workflow policy: SLSA provenance spec 1.2 / level 2. Build L3 is NOT established by the current workflow configuration.**

A historical entry in `docs/production/ASTON_PRODUCTION_GAP_REGISTER.md` records that a verifier output printed “SLSA Level: 3 (spec v1.0)” for a run whose workflow inputs requested spec 1.2 and level 2; the same evidence notes that some BuildType controls were SKIP. The later IP strategy evidence explicitly warns not to treat that output as proof of complete Build L3. The configured verifier input and its actual policy must not be conflated with a displayed level string.

The present workflow attests the SBOM and Worker dry-run bundle evidence using the watcher attestation workflow. This is useful build-evidence assurance, but the inspected configuration does not establish a dedicated versioned production release artifact built by a separately governed L3 trusted build platform with all L3 isolation/hardening requirements independently demonstrated. Nor does it prove that any deployed Worker is byte-for-byte the verified bundle.

**Decision:** retain the accurate policy-level-2 description. Do not change badges, README claims, release policy, or set `level: 3` until the full applicable L3 requirements and negative verification tests are evidenced.

### 8.3 Repository visibility and governance blocker

The GitHub repository metadata returned **public** visibility during this 2026-12-20 audit. This conflicts with the owner's standing instruction that the repository remain private and with repository governance text that describes the intended private/proprietary posture. No visibility change was made in this audit.

Treat the visibility discrepancy as a priority owner action: restore private visibility through an explicitly approved repository-settings operation, then revalidate access and workflow/attestation availability under the private repository plan. Do not assume that changing visibility is operationally neutral; check the applicable GitHub plan constraints before changing the attestation design.

### 8.4 Remaining Stage 7 work

1. Reconcile repository visibility with the owner's private-repository instruction.
2. Inspect all workflow files for mutable third-party action references, untrusted-input-to-shell paths, excessive token permissions, and privileged jobs reachable from pull requests.
3. Establish a release artifact boundary distinct from the Wrangler dry-run bundle.
4. Decide on a trusted build platform compatible with the intended private repository and plan; review its isolation and provenance guarantees before adoption.
5. Add negative tests for tampered artifacts, mismatched digest, wrong source ref, and untrusted workflow identity.
6. Verify provenance for the exact candidate release artifact and map its digest to a deployment only after a separately approved release process.

**Acceptance:** Stage 7 remains OPEN / PARTIAL. SBOM, dependency audit, signed provenance, and independent verification are present under the configured level-2 policy; repository visibility, complete workflow hardening, release artifact identity, L3 build isolation, and deployment traceability are not closed by this audit.

**Change boundary:** documentation-only audit update proposed on a branch. No merge, production deployment, Cloudflare mutation, credential operation, or repository visibility change was performed.


## 9. Current main-branch attestation evidence — 2026-12-20

**Repository commit:** `092919b4759619fb402d59f59f24da9f14fb6fb3` (merge commit for PR #356)  
**Workflow run:** [ASTON Supply Chain Assurance #50654781728](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/50654781728)  
**Verification window:** 2026-12-20 17:09:56–17:10:20 UTC  
**Change boundary:** CI execution only; no deployment or Cloudflare mutation.

### Observed results

- Dependency audit, SPDX SBOM and Wrangler Worker dry-run bundle: **SUCCESS**.
- Signed SLSA provenance job: **SUCCESS**.
- Independent provenance verification job: **SUCCESS**.
- The verifier checked six exact subjects: SPDX SBOM, SBOM checksum, Worker bundle README, Worker bundle `index.js`, source map, and bundle checksum. All six subject checks returned **PASS** against the uploaded build-evidence artifact for this commit.
- Source repository match, trusted builder allowlist, builder identity binding, and required L2 provenance fields returned **PASS**.
- Invocation ID and resolved dependencies controls labelled L3 returned **PASS**.
- Workflow inputs to the independent verifier were explicitly `spec: 1.2`, `level: 2`, `require-signatures: true`, `skip-buildtype-checks: false`, expected source repository, expected branch `main`, trusted builder, and Sigstore signer identity.
- The verifier's human-readable header printed `SLSA Level: 3 (spec v1.0)`, while the actual configured policy input was spec 1.2 / level 2. BuildType controls for expected branch, tag, versioned tag, and workflow inputs were reported as **SKIP**.

### Disposition

This run proves a fresh signed provenance and independent verification pass for the exact SBOM and Wrangler **dry-run** bundle on the current main commit under the workflow's configured SLSA spec 1.2 / level-2 policy. The output's “Level 3 (spec v1.0)” display string is not accepted as evidence of complete Build L3 because the verifier was configured for level 2 and the listed BuildType controls were skipped.

**Do not claim complete SLSA Build L3.** The current evidence does not prove a versioned production release artifact, full L3 build-platform isolation/hardening, or a byte-for-byte link between this dry-run bundle and a deployed Worker.

**Acceptance:** signed provenance and independent verification are freshly VERIFIED for the named main-branch build-evidence artifact; full Build L3 and production deployment traceability remain OPEN.
