# ASTON Supply Chain — SLSA provenance policy

## Trigger policy

- Pull requests: build the Worker bundle, generate SPDX SBOM and SHA-256
  checksums, run dependency audit, and publish build evidence. **Do not sign
  pull-request artifacts.**
- Push to protected `main`: generate the same evidence, create keyless SLSA
  provenance using GitHub Actions OIDC/Sigstore, then independently verify it.
- Push of a release tag (`v*` or `release-*`) or publication of a GitHub
  Release: create and independently verify provenance for that exact release
  commit and its build subjects.
- Scheduled/manual runs may perform audit/build steps, but do not attest unless
  the event is a push to `main`, an approved release tag, or a published
  release.

## Trust and permissions

The build job has read-only repository permissions. The attester is a separate
reusable workflow job and receives only `id-token: write`, `actions: read`,
and `contents: read`. No long-lived signing key or repository secret is used:
the attestation relies on GitHub's OIDC identity and Sigstore.

The independent verifier checks the source repository, trusted builder
workflow, signer identity, required signatures, SLSA specification and
provenance level. It verifies the SBOM and exact Worker bundle subjects emitted
by the same workflow run.

Tag/release provenance is accepted only for a commit reachable from protected
`main`. Release tags must be created from an already reviewed and merged main
commit. A PR workflow must never use `pull_request_target` or receive write
permissions to attest untrusted PR code.

## Evidence interpretation

A successful PR build is unsigned build evidence, not signed provenance.
A successful main/tag/release attestation plus independent verification is
evidence for the exact SBOM and dry-run Worker bundle. It is not proof that the
bundle was deployed, that the deployed Worker digest matches, or that runtime
production controls are healthy. Those require separate deployment evidence.
