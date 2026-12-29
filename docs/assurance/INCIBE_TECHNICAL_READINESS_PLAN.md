# ASTON OS 15.5 — INCIBE Technical Readiness Plan

**Planning window:** 2026-12-28 to 2027-01-11  
**Purpose:** prepare a reproducible technical handoff for engineering review. This document does not claim INCIBE endorsement, certification, production acceptance, or completion of unverified tests.

## Delivery objective

Reach a defensible 70–80% technical-readiness package for an engineering presentation. The percentage is a target, not a current status. Progress may be credited only when supported by repository evidence, test output, or operational evidence with its environment clearly identified.

## Non-negotiable boundaries

- Preserve ASTON OS 15.5 and existing working behavior; changes must be incremental and reversible.
- Keep ASTON OMEGA as the long-term direction, but do not expand into new OMEGA subsystems during this delivery window.
- No production deployment, production D1 migration, Cloudflare resource/binding/secret changes, queue activation, or billing changes under this plan.
- R2 remains excluded; do not attempt to enable it or resolve billing.
- Do not merge pull requests without explicit owner authorization. Do not rely on automatic merge behavior.
- Distinguish local/unit tests, CI, isolated integration, staging, and production evidence.
- A green test suite does not establish production readiness.

## Workstreams and acceptance evidence

### W1 — Governance and source control
**Tasks**
- Reconfirm default branch, branch protection/rulesets, required checks, and merge behavior.
- Keep a written baseline of controls and known gaps.
- Verify the repository's public visibility remains the owner's deliberate choice; do not change it.
**Acceptance**
- Current main SHA recorded.
- Branch-protection and required-check status documented from live GitHub reads.
- Merge path is understood; no uncontrolled merge is performed.
**Current evidence**
- Previous read-only audit recorded main as unprotected and no required checks/rulesets. Recheck before presentation.
- Governance baseline exists at docs/assurance/STAGE_1_GOVERNANCE_PROTECTION_BASELINE.md.

### W2 — Recovery JOURNAL persistence (D1)
**Tasks**
- Review the isolated branch assurance/recovery-journal-d1-adapter.
- Run the dedicated test:recovery-journal-d1 suite in an authorized CI/test path.
- Rehearse migration 0004_recovery_workflow_journal.sql only against aston-d1-rehearsal.
- Verify insert, identical retry, changed-content conflict, cross-tenant conflict, missing-D1 fail-closed behavior, schema/indexes, and restore procedure.
- Verify workflow integration and tenant identity derivation.
**Acceptance**
- Test output and environment recorded.
- Rehearsal migration and rollback/restore evidence captured.
- No production migration or deployment is implied.
**Known limitation at plan creation**
- Migration 0004 exists only on the isolated branch and is not registered/applied in production.
- The branch's latest commit had no associated Actions run and no combined status in the latest read. Do not call this CI-green.
- The standard Cloudflare CI branch filters were restored; this branch is not currently included in the push branch filter. Establish an authorized CI path before counting this suite as passed.

### W3 — Identity, authorization, and execution safety
**Tasks**
- Re-run relevant auth/RBAC, tenant isolation, anti-replay, SafetyInterlock, idempotency, queue contract, and recovery fail-closed suites.
- Confirm queue consumer remains inactive and no untrusted payload identity is accepted.
- Document manual approval boundaries and disabled automation.
**Acceptance**
- Named test suites, run IDs, environment, and results are recorded.
- No operational activation is performed.

### W4 — Cryptographic trust
**Tasks**
- Inventory signer/KMS/HSM integration and issuer lifecycle.
- Re-run adapter and fail-closed tests.
- Document what is implemented versus mocked, injected, or unconnected.
**Acceptance**
- No claim of live KMS/HSM until a real provider integration and independent evidence exist.
- Key custody, rotation, revocation, and recovery gaps are explicit.

### W5 — Supply chain
**Tasks**
- Collect current SBOM, provenance, checksum, and verification artifacts.
- Reconcile build provenance with versioned release and deployed Worker digest.
- State actual SLSA evidence level and remaining gaps.
**Acceptance**
- Artifact identifiers, commit, workflow run, and verification results are traceable.
- Do not claim SLSA L3 without its required controls and evidence.

### W6 — Observability and operations
**Tasks**
- Recheck current logs/traces/Analytics Engine evidence and data freshness.
- Separate historical data, isolated one-shot evidence, and current production telemetry.
- Document alerting gaps, runbooks, rollback, and incident response.
**Acceptance**
- Freshness and environment are explicit.
- No production alerting claim without a demonstrated end-to-end signal.

## 14-day sequence

| Window | Focus | Required output |
|---|---|---|
| Dec 28–29 | W1 governance + baseline | Updated control snapshot and merge-safety decision |
| Dec 30–Jan 1 | W2 D1 Recovery | CI/test evidence and rehearsal report |
| Jan 2–3 | W3 identity and execution | Security/execution test matrix |
| Jan 4–5 | W4 cryptographic trust | Signer/KMS gap and evidence report |
| Jan 6–7 | W5 supply chain | SBOM/provenance/release evidence pack |
| Jan 8–9 | W6 observability | Freshness, telemetry, and operations report |
| Jan 10 | Integrated validation | Consolidated failures, regressions, and risk register |
| Jan 11 | Engineering handoff | Architecture, evidence index, known gaps, next-work plan |

## Presentation handoff package

1. Architecture and component map.
2. Repository commit and build provenance.
3. Test matrix with pass/fail/not-run and environment.
4. Security and tenant-isolation evidence.
5. Persistence and recovery rehearsal evidence.
6. Cryptographic implementation boundary and KMS/HSM gaps.
7. SBOM and provenance artifacts with actual assurance level.
8. Observability and operational limitations.
9. Prioritized risk register with owner/action/acceptance criteria.
10. Engineer continuation plan.

## Progress accounting

Use separate measures: engineering implementation, verification, operational readiness, and handoff completeness. Do not combine these into a single optimistic percentage. The 70–80% target refers to the defensible presentation package, not production certification.

## Initial blockers to resolve

1. No verified CI run/status for the Recovery D1 branch head at plan creation.
2. main protection and merge controls require fresh confirmation and owner action if still absent.
3. Recovery D1 migration remains rehearsal-only until separately authorized.
4. Live KMS/HSM, production telemetry freshness, SLSA L3, and production rollback remain unproven or incomplete based on the last audit.

**Status:** plan created; execution evidence is pending.

## Execution update — 2026-12-29
- Recovery D1 local SQLite contract workflow: SUCCESS, run [52413752043](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52413752043).
- The workflow passed `npm run test:recovery-journal-d1` and `npm run check` on Node.js 22.
- This does not establish live Cloudflare D1 integration.
- Cloudflare D1 inventory did not contain `aston-d1-rehearsal`. The existing `aston-d1-restore-drill-20261215` contains 42 tables and is not treated as disposable; no migration was applied.
- GitHub rulesets inventory returned an empty list. The branch-protection endpoint for `main` returned 403 to the connected integration, so fresh protection state could not be confirmed in this pass; the prior audit recorded `main` as unprotected.
- No PR was created, no merge was attempted, and no production resource was modified.


## Execution update — 2026-12-29 (authorized D1 rehearsal)
- Owner authorized creation of a dedicated rehearsal D1 database and application of migration 0004 only there.
- Created `aston-d1-rehearsal` (UUID `9c6bc8bf-e6a4-4a16-a604-c32eb8e099b8`), with read replication disabled.
- Applied the exact migration 0004 DDL. Live Cloudflare D1 confirmed the table, all 11 columns, primary key, and both tenant indexes.
- Live SQL checks: insert succeeded; identical retry produced zero additional changes; conflicting same-workflow insert did not overwrite the original; tenant A read returned one synthetic row and tenant B returned zero; invalid digest length was rejected by CHECK constraint.
- All synthetic rehearsal rows were removed; final row count is zero.
- Dedicated validation workflow run `52414023979` completed SUCCESS on commit `da3d3982ddf8b155286f5a2760318dbed54a5d10`. It passed identity/recovery/tenant tests, crypto/provenance/observability tests, and Recovery D1 local SQLite contract tests.
- A fresh run `52414445306` is in progress for the latest evidence commit `9258c50307b2e5a744ff024af5240e9b1e28b51a`; do not claim it passed until completed.
- Live D1 rehearsal does not prove Worker-to-D1 integration or production Recovery end-to-end. Production migration/binding/deployment remain untouched.
