# ASTON OS 15.5 — Phase 1 Repository Governance Inventory

**Assessment date:** 2026-12-19  
**Repository:** `adminastonpay-blip/Agente-OS-15.5--hector-zapata`  
**Default branch:** `main`  
**Repository visibility:** Private (confirmed from repository metadata during this assessment)  
**Change type:** Documentation-only inventory; no enforcement or infrastructure changes.

## Executive status

**Phase 1: IN PROGRESS — not yet accepted.**

The repository is private and the current `.github/CODEOWNERS` file routes several sensitive paths to `@adminastonpay-blip`. However, the available evidence does not establish that `main` is protected by an enforced branch rule, that required CI checks are configured, or that administrator bypass/deletion/force-push controls are active.

A checklist or CODEOWNERS file is not equivalent to GitHub-enforced branch protection.

## Evidence observed

| Control | Evidence | Status |
|---|---|---|
| Private repository | GitHub repository metadata returned `visibility: private` on 2026-12-19 | VERIFIED |
| Default branch | Repository metadata returned `main` | VERIFIED |
| CODEOWNERS exists | `.github/CODEOWNERS` exists and assigns `.github/`, Wrangler configs, audit, safety, DO and `schema.sql` paths to `@adminastonpay-blip` | VERIFIED — PARTIAL COVERAGE |
| Ownership of all critical paths | Current CODEOWNERS does not explicitly cover `src/security/`, `src/auth/`, `migrations/`, or release manifests; `.github/` does cover workflow files | GAP |
| Branch protection / ruleset | No current enforcement response or settings export was available in this assessment | UNKNOWN — MUST VERIFY IN GITHUB SETTINGS |
| Required CI checks | Workflows exist, but the required-check configuration for `main` was not verifiable | UNKNOWN |
| MFA and collaborator review | Account-level and collaborator controls are not evidenced by repository files | UNKNOWN |
| Direct push / force-push / deletion restrictions | No current enforcement evidence | UNKNOWN |
| Admin bypass policy | No current enforcement evidence | UNKNOWN |

## Existing repository guidance

`docs/GITHUB-ADMIN-SECURITY-SETUP.md` already specifies the intended controls: pull-request-only changes, independent approval, CODEOWNERS review, stale-approval dismissal, conversation resolution, required CI checks, force-push/deletion blocking, read-only default Actions token permissions, restricted Actions and protected deployment environments.

That document is guidance only. It does not prove that the settings have been enabled.

The OSPS baseline also records branch protection, MFA, and collaborator controls as verification items. ASTON remains private and proprietary; this phase does not recommend making it public or changing its license.

## Required closure actions

1. In GitHub repository Settings, inspect the active rulesets and branch protection for `main`; export or record the actual settings.
2. Enforce pull requests before merging; block force pushes and deletion of `main`.
3. Require the stable CI checks that are actually present and consistently named. Do not select guessed or stale check names.
4. Require an independent approval where the repository's plan and collaborator model permit it; define a documented owner emergency-bypass procedure.
5. Extend CODEOWNERS coverage to `src/security/`, `src/auth/`, `migrations/`, release manifests and any other security-critical policy paths after checking the current directory layout.
6. Confirm MFA/passkey enforcement and remove stale collaborators or broad tokens through account settings.
7. Re-check the effective settings after saving; retain a dated evidence snapshot.

## Safety boundaries

- No changes to application runtime code, production Worker, Cloudflare resources, secrets, DNS, D1, R2, queues or deployments.
- No repository visibility change.
- No history rewrite, branch deletion, force push or automatic merge.
- Do not declare Phase 1 complete until enforcement is independently verified.

## Acceptance criteria

Phase 1 is accepted only when the repository is confirmed private; `main` is demonstrably protected against direct pushes, force pushes and deletion; pull requests and the selected required checks are enforced; ownership coverage is complete for critical paths; and MFA/access-review evidence is recorded. Any plan limitation must be explicitly documented rather than represented as an enabled control.
