# ASTON Stage 1 — Evidence Baseline (2026-12-29)

- **Parent:** `docs/incibe/ASTON_STAGE_1_INCIBE_READINESS_EXECUTION.md`
- **Baseline commit inspected:** `10afc26c97a8d24c6d0e55ae9f4aee1c788538c3` (`main`, base of PR #396)
- **Review type:** read-only repository and documentation inventory
- **Status:** initial baseline; no test execution is claimed by this document
- **Purpose:** prioritize Stage 1 work that can materially improve the INCIBE evidence package.

> This is not a new audit certification. File presence and test definitions are not test results. Historical CI evidence must be tied to the exact commit and run before being called current.

## 1. Test entry points located in package.json

| Domain | Command | What the command is intended to exercise | Current evidence status in this baseline |
|---|---|---|---|
| Static/type validation | `npm run check` | TypeScript compilation | Script located; current run not inspected |
| Core authorization | `npm run test:security` | Request guards, auth/roles, tenant and governed-action tests | Script located; current run not inspected |
| Safety | `npm run test:safety` | Output guard, interlock routing and mission safety | Script located; current run not inspected |
| Control Gate | `npm run test:control-gate` | Control Gate invariants | Script located; current run not inspected |
| Proof/AUPC | `npm run test:proof` | Attestation, issuance, verifier, trust bundles, registry and offline package tests | Script located; current run not inspected |
| Independent verification | `npm run test:proof-verify` | Regulator SDK and proof verification route | Script located; current run not inspected |
| Key registry | `npm run test:aupc-registry` | Verifier, trust bundle and sovereign key registry tests | Script located; current run not inspected |
| OTS | `npm run test:ots` | OTS verifier and timestamp adapter | Script located; current run not inspected |
| PQ fail-closed | `npm run test:crypto-pq-fail-closed` | Cryptographic fail-closed regression tests | Script located; current run not inspected |
| ML-DSA signer contract | `npm run test:ml-dsa65-signer-contract` | Signer contract | Script located; current run not inspected |
| ML-DSA KMS adapter | `npm run test:aws-kms-ml-dsa65-adapter` | AWS KMS adapter contract | Script located; current run not inspected |
| ML-DSA registry | `npm run test:ml-dsa65-key-registry` | PQ key registry contract | Script located; current run not inspected |
| Issuer identity/lifecycle | `npm run test:issuer-identity`, `npm run test:issuer-gateway` | Issuer identity and lifecycle gateway | Scripts located; current run not inspected |
| Tenant isolation | `npm run test:rag-isolation`, `npm run test:d1-tenant-isolation-hito3` | RAG and local D1 tenant isolation | Scripts located; current run not inspected |
| Recovery runtime | `npm run test:recovery-workflow-runtime` | RecoveryWorkflow runtime harness | Script located; current run not inspected |
| Recovery staging | Manual workflow `.github/workflows/recovery-workflow-staging-validation.yml` | Remote isolated staging resilience suite | Prior run #52461575227 was the earlier smoke script, not proof of the five-control suite |
| Supply chain | `.github/workflows/supply-chain-assurance.yml` | SBOM/provenance generation and verification | Workflow and historical evidence exist; current candidate run must be checked |

## 2. Findings that materially affect the INCIBE demonstration

### 2.1 Human approval and separation of duties

The source audit `docs/assurance/ASTON_HUMAN_SOVEREIGN_AUTHORITY_SOURCE_AUDIT_2026-12-08.md` records a source-level gap: requester/creator self-approval was not shown to be rejected in the reviewed defense and governed-plan approval paths. The audit identifies relevant source and tests:
- `src/do/safety-interlock.ts`
- `src/routes/defense.ts`
- `src/agents/governed.ts`
- `tests/safety-interlock-direct.test.mts`
- `tests/governed-human-approval.test.mts`
- `tests/defense-approval-attribution.test.mts`

**Stage 1 action:** re-inspect the current source and add explicit negative regression tests for same-actor approval before claiming separation of duties. The 2026-12-08 finding is a historical source-review finding, not a claim that the same defect is still present in the baseline commit until rechecked.

### 2.2 Real external execution boundary

The technical traceability audit `docs/assurance/ASTON_SOVEREIGN_2030_TECHNICAL_TRACEABILITY_AUDIT.md` states that the reviewed governed execution path marked outcomes `simulated: true` and did not establish a general protected external action adapter.

**Stage 1 action:** the INCIBE demo must clearly distinguish governed decision/proof behavior from real-world external side effects. Use a controlled synthetic scenario; do not imply a real external action occurred unless an independently sourced outcome is available.

### 2.3 AUPC and trust resolution

The repository contains verifier, trust-bundle, registry, issuer-identity and lifecycle test entry points. The same traceability audit identifies operational trust/key authority and external timestamp dependencies as not fully verified in its reviewed scope.

**Stage 1 action:** inventory actual implemented contracts and CI runs; distinguish local/synthetic tests from configured production trust roots, operational key lifecycle and independent timestamp verification.

### 2.4 RecoveryWorkflow staging

- PR #395 introduced the five-control staging resilience runner and manual workflow.
- The previously inspected Actions run #52461575227 invoked `scripts/recovery-workflow-staging-smoke.mjs`, not `scripts/recovery-workflow-staging-resilience.mjs`.
- Therefore that run proves only the earlier smoke test, not all five resilience controls or the new cleanup assertions.
- A new manual run must be inspected for the exact script, five-control assertions, unique-prefix cleanup, baseline restoration and preservation of the pre-existing sentinel row.
- No production D1 or Worker deployment is part of this gate.

### 2.5 Supply-chain assurance

The repository contains supply-chain assurance documentation and a workflow. Existing documentation distinguishes provenance evidence from SLSA Build Level 3. Do not state L3 unless the exact candidate workflow, builder isolation and independent verification evidence satisfy that level.

## 3. Evidence language for the presentation

Use these labels on every slide or appendix:

- **Designed:** architecture or policy intent documented.
- **Implemented:** source code exists at the cited commit.
- **CI-tested:** exact workflow passed on the cited commit and test scope is stated.
- **Staging-validated:** the exact isolated staging workflow completed and its logs show the intended test path.
- **Production-verified:** exact deployed version/configuration and end-to-end behavior were verified in production under explicit authorization.
- **Independently assessed:** a qualified external assessor issued a report for the stated scope.

Do not upgrade a status because a workflow exists, a test is named in package.json, a dry run passes, or an earlier commit had a green run.

## 4. Prioritized O1 backlog

| Priority | Work item | Closure evidence | INCIBE value |
|---|---|---|---|
| P0 | Reconcile current main tests/workflows to exact runs and commits | Evidence index with run IDs, SHAs, conclusions and limitations | Prevents unsupported claims |
| P0 | Execute current self-approval regression tests on a named PR/main commit | Test results + green CI on exact SHA; preserve the no-self-approval invariant | Demonstrates human control and separation of duties |
| P0 | Confirm RecoveryWorkflow five-control staging result | New run logs, five assertions, cleanup and baseline/sentinel checks | Demonstrates controlled recovery and tenant isolation |
| P1 | Produce a repeatable synthetic demo for Control Gate → approval → evidence verification | Demo script, expected outputs, logs and limitations | Makes the technical proposition understandable |
| P1 | Build a control/evidence traceability appendix | Control → source → test → CI run → limitation | Enables assessor review |
| P1 | Reconcile key/issuer lifecycle and PQ claims | Profile inventory and test/run evidence | Avoids overstating quantum readiness |
| P2 | Complete IP and threat-model evidence register | Assets, boundaries, risks, provenance/licence inventory and legal questions | Establishes ownership and risk awareness |

## 5. Current disposition

- **Etapa 1:** initiated; O1 evidence baseline in progress.
- **Etapa 0:** not declared closed by this document.
- **INCIBE readiness percentage:** not recalculated here. This static inventory adds traceability but earns no execution credit by itself.
- **Production readiness:** not claimed.
- **Next safe action:** run the focused self-approval and governed-approval tests on an isolated PR branch; independently resolve the RecoveryWorkflow staging workflow input/run issue.


## 6. Reconciliation update — current main source inspection

A second read-only inspection of the exact baseline commit `10afc26c97a8d24c6d0e55ae9f4aee1c788538c3` found that the historical 2026-12-08 self-approval gap has since been addressed in current source and tests:

| Flow | Current source guard | Negative test located | Current status |
|---|---|---|---|
| SafetyInterlock defense decision | `src/do/safety-interlock.ts` rejects approval when approver equals original requester | `tests/safety-interlock-direct.test.mts` — requester cannot approve own action | Source + test located; execution on baseline commit not yet verified |
| Defense approval route | `src/routes/defense.ts` compares Access actor with trusted `requester_actor` from approval context | `tests/defense-approval-attribution.test.mts` — `DEFENSE-APPROVAL-SELF-001` | Source + test located; execution on baseline commit not yet verified |
| Governed agent plan | `src/agents/governed.ts` rejects when approver actor equals `plan.created_by` | `tests/agent-plan-tenant-isolation.test.mts` asserts rejection and no approval/update writes | Source + test located; execution on baseline commit not yet verified |

This supersedes the older source-level gap as a description of the current source state. The older audit remains historical evidence and must not be presented as an unresolved current defect. No code changes were made during this inspection.

**Revised O1 next action:** execute these three targeted test files and the relevant authorization suites on a pinned candidate commit, then capture the exact CI run and commit SHA. Until then, the correct status is **source + negative tests located; current execution not verified**.

## 7. CI evidence addendum — human approval separation

**Verification date:** 2026-12-29  
**Workflow:** `ASTON Stage 1 — Human approval separation evidence`  
**Run:** [GitHub Actions #52478804363](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52478804363)  
**Candidate commit:** `eefadf97b2c58481de0dbb7e4dfecf0b96ef5ee5`  
**Branch / PR:** `test/stage1-human-approval-ci-20261229` / [PR #397](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/pull/397)  
**Runner:** GitHub-hosted Ubuntu 24.04; Node.js 22.23.5  
**Job conclusion:** `success`

### Executed results

| Check | Result | Evidence scope |
|---|---:|---|
| `npm run check` | PASS | TypeScript `tsc --noEmit` |
| `tests/safety-interlock-direct.test.mts` | 5/5 PASS | Includes rejection when original requester attempts to approve |
| `tests/defense-approval-attribution.test.mts` | 4/4 PASS | Includes `DEFENSE-APPROVAL-SELF-001` |
| `tests/agent-plan-tenant-isolation.test.mts` + `tests/governed-human-approval.test.mts` | 8/8 PASS | Includes creator self-approval rejection, tenant scoping, approver role and durable approval receipt behavior |
| `npm run test:governed-approval-concurrency` | 2/2 PASS | Competing approvers yield one transition/receipt; failed receipt insert rolls back state transition |

**Total:** 19 test assertions passed across the four test invocations; zero failed, skipped or cancelled. TypeScript check passed.

### What this establishes

- The listed human-approval and requester/approver separation regression tests passed on the exact candidate commit above.
- The CI job used read-only repository permissions (`contents: read`) and did not require Cloudflare credentials, production access, or deployed resources.
- The result is **CI-tested** for this defined test scope.

### What this does not establish

- It does not prove production deployment, live Cloudflare/D1 behavior, or end-to-end external action execution.
- It does not close all authorization/security controls in ASTON.
- It is not an independent security assessment or certification.
- PR #397 remains a Draft PR and has not been merged as of this addendum.

**Disposition:** the prior “execution not verified” status for these focused self-approval and governed-approval regression tests is superseded by this exact green CI evidence. The separate RecoveryWorkflow five-control staging gate remains open and must be evidenced by its own manual staging run.
