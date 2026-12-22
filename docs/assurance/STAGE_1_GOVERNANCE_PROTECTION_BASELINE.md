# ASTON Stage 1 — Governance and Repository Protection Baseline

**Status:** BASELINE DOCUMENTED — GitHub enforcement remains partially unverified  
**Scope:** repository governance only. This change does not modify application runtime, Cloudflare resources, secrets, deployments, billing, databases, queues, or cryptographic keys.

## 1. Non-negotiable change controls

1. Preserve ASTON OS 15.5 and all existing working behavior. Changes must be additive, scoped, reversible, and compatible.
2. No production deployment, infrastructure mutation, secret/key rotation, database migration, queue activation, or billing change without explicit authorization for that specific action.
3. No pull request may be merged without explicit human approval from the repository owner. A green workflow is evidence of checks, not merge authorization.
4. Draft pull requests must remain drafts until the owner explicitly requests readiness for review.
5. Do not use force-push, destructive reset, broad revert, or architecture migration as a routine remediation.
6. Every change must state scope, files affected, tests, operational impact, rollback, and any external dependencies.
7. When evidence is incomplete, report BLOCKED or INDETERMINATE rather than PASS.

## 2. Required pull-request lifecycle

- Work on a dedicated branch from the current `main`.
- Keep changes small and isolated.
- Open a draft PR for review; do not enable auto-merge.
- Run the relevant required checks and report their exact results.
- Obtain explicit owner approval before merging.
- Verify the resulting merge commit and post-merge checks.
- Do not infer approval from comments such as "green", "passed", or from CI completion.

## 3. Repository baseline observed on 2026-12-22

| Control | Observed result | Interpretation |
|---|---|---|
| Default branch | `main` | Confirmed |
| Repository visibility | Public | Current API metadata; no change made |
| Auto-merge repository setting | Disabled | Confirmed by repository metadata |
| Repository rulesets | Empty list | No rulesets returned by the API |
| Branch protection for `main` | Not readable (HTTP 403, integration permission) | Unknown; must not be described as enabled or disabled |
| CODEOWNERS | Present | Owner review routing exists for selected sensitive paths |

The repository metadata currently reports public visibility. This document records that observation only; it does not authorize or perform a visibility change.

## 4. Required governance controls to close Stage 1

- [ ] Verify branch protection for `main` with an authorized GitHub administrator.
- [ ] Configure required status checks and prevent direct pushes to `main`, if not already enforced.
- [ ] Require owner review for changes to security, cryptography, deployment, workflow, and infrastructure configuration.
- [ ] Confirm no workflow, bot, or repository rule can merge a PR without explicit owner authorization.
- [ ] Confirm repository visibility and access list with the owner.
- [ ] Verify the effective controls with read-only evidence after configuration.

These are proposed acceptance requirements, not claims that GitHub currently enforces them. Any setting change requires explicit owner authorization.

## 5. Stage 1 acceptance criteria

Stage 1 is complete only when:
- repository visibility and authorized collaborators are confirmed by the owner;
- `main` protection and required checks are verified;
- direct pushes are restricted according to the approved policy;
- PR merge authorization is controlled by the owner and no unattended merge path remains;
- CODEOWNERS coverage is confirmed for sensitive paths;
- evidence is recorded without changing application runtime or production infrastructure.

## 6. Safety boundary

This baseline is documentation only. It intentionally does not change GitHub settings, branch protection, rulesets, Actions permissions, collaborators, repository visibility, production services, or application code.
