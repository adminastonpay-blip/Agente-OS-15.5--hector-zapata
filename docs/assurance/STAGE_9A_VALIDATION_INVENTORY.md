# ASTON OS 15.5 — Stage 9A Validation Inventory and Acceptance Matrix

**Status:** BASELINE CREATED — execution evidence pending  
**Baseline branch:** `assurance/stage-9a-validation-matrix`  
**Base commit:** `8d15dcf4332daa001abd1aca887283a642c9c075`  
**Date:** 2026-12-21  
**Purpose:** establish a reproducible validation inventory before running the Stage 9 security, persistence, recovery and end-to-end gates.

## 1. Evidence rules

- This document is an inventory and acceptance contract, not a test execution report.
- No test is marked PASS merely because a script exists or an earlier workflow passed on another commit.
- Every result must record the exact commit, workflow/run or command, environment, timestamp, exit status and relevant redacted evidence.
- Classify results as **PASS**, **FAIL**, **BLOCKED**, or **NOT VERIFIED**.
- Unit tests, source-structure tests, local integration tests, live staging tests and production observations are distinct evidence classes.
- A green CI run does not prove live Cloudflare resource behavior or production deployment state.
- Never include credentials, customer payloads, raw tenant/actor identifiers or secrets in evidence.

## 2. Current test inventory from `package.json`

The following commands are present on the baseline commit. Their presence is not evidence that they have been executed for Stage 9.

| Assurance domain | Existing command(s) | Evidence class / limitation | Stage 9A status |
|---|---|---|---|
| TypeScript and Worker packaging | `npm run check`; CI Wrangler dry-run | Static type/build validation; dry-run is not a deploy | NOT RUN in Stage 9 |
| Security and authorization | `npm run test:security`; `npm run test:safety` | Unit/structural tests across auth, roles, request guards and safety; not a live route crawl | INVENTORIED |
| Control Gate and recovery | `npm run test:control-gate`; `npm run test:recovery-gate`; `npm run test:recovery-e2e` | Deterministic tests; verify the exact harness before treating as end-to-end | INVENTORIED |
| Tenant isolation / RAG | `npm run test:rag-isolation`; `npm run test:d1-tenant-isolation-hito3` | Application tests plus local D1 integration; no remote or production D1 | INVENTORIED |
| D1 schema and migration contracts | `npm run test:d1-schema-reconciliation`; `npm run test:d1-production-migration-contract`; `npm run test:d1-production-execution-gate`; `npm run test:d1-migration-runner-rollback`; `npm run test:d1-runtime-consumer-contract`; `npm run test:d1-schema-snapshot-rehearsal` | Local/contract/rehearsal tests; no production migration authorized | INVENTORIED |
| Proof and trust | `npm run test:proof`; `npm run test:proof-verify`; `npm run test:aupc-registry`; `npm run test:ots`; `npm run test:trust-manifest` | Deterministic trust/proof tests; external timestamp availability and independent trust operations require separate evidence | INVENTORIED |
| Cryptographic fail-closed behavior | `npm run test:crypto-pq-fail-closed`; `npm run test:ml-dsa65-signer-contract`; `npm run test:aws-kms-ml-dsa65-adapter`; `npm run test:ml-dsa65-public-key-contract`; `npm run test:ml-dsa65-key-registry` | Contract/unit coverage; does not prove a production KMS/HSM key or live signer | INVENTORIED |
| Provenance / supply chain | `npm run test:provenance-characterization`; `npm run test:provenance-consumers` | Software characterization; SLSA builder isolation and deployed digest mapping remain separate gates | INVENTORIED |
| Observability | `npm run test:observability` | Deterministic evaluator/adapter tests; no live production ingestion or alert delivery claim | INVENTORIED |
| Staging isolation | `npm run test:staging-boundary`; `npm run test:staging-config-isolation` | Source/config guard tests; not a live staging deployment test | INVENTORIED |
| Credential metadata | `npm run test:credential-metadata-audit`; `npm run audit:worker-credential-metadata` | Repository/config metadata audit; does not rotate or validate secret values | INVENTORIED |
| P1 governance integration | `npm run test:p1-governance`; `npm run test:p1-full-integration` | Test harness integration; external Access/AUPC trust and production bindings remain separate | INVENTORIED |
| Offline evidence package | `npm run test:offline-package` | Local package integrity tests; external anchor/retention are separate | INVENTORIED |

## 3. Acceptance matrix

| ID | Gate | Required proof | Current classification |
|---|---|---|---|
| 9A-01 | Inventory reproducibility | Current package scripts, source areas and CI workflows identified on a pinned commit | INVENTORY RECORDED; execution pending |
| 9A-02 | Baseline CI | Typecheck, targeted tests, full required CI and Wrangler dry-run on the selected candidate SHA | NOT VERIFIED |
| 9B-01 | Authentication and default deny | Positive/negative tests for anonymous, invalid credentials, unknown roles, expired/revoked credentials and unsupported methods | PARTIAL TESTS EXIST; full route coverage NOT VERIFIED |
| 9B-02 | Authorization / RBAC | Role-by-route matrix for reads, writes, policy administration, proof issuance, recovery and governed-agent actions | PARTIAL TESTS EXIST; full handler coverage NOT VERIFIED |
| 9B-03 | Tenant isolation | Cross-tenant read/write attempts across D1, RAG, lineage, governed agents, caches/queues and object storage where applicable | LOCAL/UNIT COVERAGE EXISTS; full path coverage NOT VERIFIED |
| 9B-04 | Input and abuse controls | Malformed/oversized payloads, content types, replay, rate limits, enumeration and resource exhaustion | PARTIAL TESTS EXIST; runtime limits NOT VERIFIED |
| 9B-05 | Secrets and privacy | No credential leakage in source, artifacts, logs or error responses; redaction and rotation evidence | REPOSITORY SCANS EXIST; live secret lifecycle NOT VERIFIED |
| 9C-01 | D1 persistence | Local isolated integration for canonical schema, transactions, tenant predicates and migration ordering | LOCAL HARNESS EXISTS; current run NOT VERIFIED |
| 9C-02 | Idempotency and concurrency | Duplicate request, same-key/different-digest conflict, concurrent claims and retry boundaries | TARGETED TESTS EXIST; full service-path proof NOT VERIFIED |
| 9C-03 | Recovery and durability | Restart/replay, lease expiry, dead-worker recovery, DLQ, cancellation and rollback evidence | TARGETED TESTS EXIST; current full run NOT VERIFIED |
| 9C-04 | Failure behavior | Missing dependencies, malformed storage responses, signer unavailable and persistence failure remain fail-closed/indeterminate | PARTIAL CONTRACT TESTS; integrated proof NOT VERIFIED |
| 9D-01 | Cross-component integration | Authenticated request through policy, Control Gate, persistence, execution and audit evidence using isolated fixtures | NOT VERIFIED |
| 9D-02 | Operational acceptance | Monitored alert delivery, backup/restore, rollback rehearsal, incident tabletop and named responders | NOT VERIFIED |

## 4. Known evidence boundaries and blockers

1. The HTTP authorization inventory dated 2026-12-07 is source-derived and explicitly not a live endpoint crawl. It records that route-by-route request tests and handler-level tenant tests remain follow-up work.
2. The D1 tenant-isolation harness uses local Wrangler D1 and synthetic tenants. It does not access remote staging or production D1.
3. The existing production security evidence matrix requires reproducible evidence and explicitly rejects treating unit tests as substitutes for integration, authorization, tenant-isolation or operational tests.
4. Stage 8 remains open: isolated 8B write/query is proven; production telemetry freshness, 8C source-to-evaluator integration, durable alert persistence/delivery and 8D operational rehearsal are not proven.
5. PR #371 (Analytics Engine SQL adapter correction) is a separate open PR at the time of this baseline. This Stage 9A inventory does not approve or merge it.
6. Stage 7 supply-chain evidence does not establish full SLSA Build Level 3 or a verified digest-to-deployed-Worker mapping.

## 5. Safe execution order

1. Pin the candidate commit and collect the current required workflow status.
2. Run `npm ci`, `npm run check`, and the targeted test suites in CI or an isolated local environment.
3. Run local D1 tenant-isolation and migration rehearsals only against temporary local state.
4. Review failures and classify them; do not weaken tests to obtain a green result.
5. Proceed to Stage 9B security coverage and Stage 9C persistence/recovery only after the baseline results are recorded.

## 6. Explicit non-actions

This Stage 9A slice does not deploy a Worker, change Cloudflare account settings, modify production bindings, write to production D1 or Analytics Engine, access or mutate R2, alter billing, rotate secrets, create credentials, change repository visibility, or merge any pull request.

**Gate:** Stage 9A is complete only when the inventory is reviewed against the current candidate commit and the baseline validation results are recorded. Stage 9 overall remains open until the 9B–9D acceptance matrix is satisfied with reproducible evidence.
