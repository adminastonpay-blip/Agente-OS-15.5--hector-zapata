# ASTON OS 15.5 — Production Closure Gap Register

**Document ID:** ASTON-PROD-GAPS-001  
**Version:** 1.0.0  
**Baseline date:** 2026-12-11  
**Status:** OPEN — audit-derived working register; all findings require revalidation before closure  
**Owner:** ASTON Engineering / project owner  
**Repository:** Private; default branch `main`  
**Scope:** Production-readiness closure for the existing ASTON OS 15.5 system  
**Change boundary:** Documentation only. This register does not authorize runtime, infrastructure, credential, database, deployment, merge, or destructive changes.

## 1. Executive decision

**Production closure: NO-GO (as of the baseline date).**

The audit identified unresolved or unverified discrepancies between repository configuration, live Cloudflare resources, deployed runtime state, CI governance, and cryptographic issuance/verification contracts. A successful health response or successful CI workflow is useful evidence, but neither independently establishes production readiness.

This register is a work-control document, not a claim that every finding has been independently reproduced after the audit. Before acting on any item, refresh the relevant live evidence and record the timestamp, resource, command/API view, and result.

## 2. Non-negotiable controls

1. Preserve the existing private repository and current ASTON OS 15.5 implementation. No migration or replacement project.
2. Do not remove, reset, rewrite, or regress functioning code or previously accepted milestones.
3. No production deploy, live binding change, D1 migration/write, secret rotation/revocation, key rotation, resource deletion, PR merge, or irreversible operation without explicit approval for that specific action.
4. Work sequentially: evidence → isolated change → automated tests → independent verification → approval → controlled release.
5. Treat missing, stale, contradictory, or unavailable evidence as **UNKNOWN / NOT VERIFIED**, never as healthy.
6. Preserve fail-closed behavior. Prefer **INDETERMINATE** over an unsupported **VALID** result.
7. Do not begin pilots, commercial rollout, investor launch materials, or ASTON Q-Lock until production closure is accepted.
8. Do not put secret values, private keys, tokens, or sensitive account data in this document, issues, logs, or PR descriptions.

## 3. Priority definitions

- **P0 — Production blocker:** credible risk to credential security, environment isolation, data integrity, or core production execution. Must be resolved or formally shown not applicable before go-live.
- **P1 — Required assurance:** security, cryptographic trust, recoverability, observability, or governance evidence required for a defensible production acceptance.
- **P2 — Operational completion:** documentation, compliance, and operational maturity items that must be completed or explicitly risk-accepted before the applicable launch scope.

## 4. Master register

| ID | Priority | Area | Baseline finding / evidence (2026-12-11) | Required outcome / acceptance criteria | Status |
|---|---|---|---|---|---|
| PROD-001 | P0 | Runtime credentials | Live Worker settings showed `API_KEY` as `plain_text`; `SENSOR_API_KEY` was absent. This conflicts with earlier dashboard confirmations. The live settings response exposed a credential value to the audit process; value is intentionally not recorded here. | Verify credential bindings by **type and presence only** in the intended Worker/environment; install independent secret values through the Cloudflare secret interface; prove Bearer admin auth and sensor header auth with positive and negative tests; confirm separation from `PAYMENT_API_KEY` and `AUDIT_SECRET`; only then plan any old-key revocation with explicit approval. Never paste values into chat or docs. | OPEN — critical contradiction; rotation not confirmed |
| PROD-002 | P0 | Staging / production isolation | Deployed staging Worker `aston-engineering-api-staging` was observed bound to the same D1 database ID as production. The tracked `wrangler.staging.toml` declares a different staging Worker name and a dedicated staging D1 ID. | Reconcile deployed staging identity with source configuration. Prove staging DB, queues, Vectorize, DO namespaces, secrets, and routes are isolated from production. Run a non-destructive isolation test before any staging write/integration test. No staging writes against the shared production DB. | OPEN — critical |
| PROD-003 | P0 | D1 schema / environment drift | Audit observed only two tables in production D1 Studio versus 21 in the dedicated staging D1 Studio; production binding name in `wrangler.toml` also differs from Cloudflare resource display name. Basic `SELECT 1` health is not schema readiness. | Produce a schema inventory for each environment; map migrations to expected tables/indexes; identify authoritative migration history; reconcile drift without destructive reset; validate migration plan on isolated staging; obtain explicit approval before production D1 writes/migrations. | OPEN — schema parity unproven |
| PROD-004 | P0 | Production resource bindings | Live production Worker diagram did not show several source/config-required resources, including Vectorize and selected journal/archive/AUPC/issuer-identity resources. Previous health evidence reported Vectorize and journal unavailable. | Create a binding-to-code dependency matrix. For every required resource, verify account resource, binding name, permissions, namespace/index/bucket identity, and live read/write test appropriate to the resource. Mark optional resources explicitly and prove graceful fail-closed behavior where absent. No live binding changes without approval. | OPEN — partial runtime capability |
| PROD-005 | P0 | Deployed artifact traceability | Active production Worker deployment observed as created 2026-12-04; repository `main` had later commits as of the audit. Exact deployed source commit/artifact mapping was not established. | Establish immutable mapping: repository commit → build workflow/run → artifact digest/provenance → deployment version ID → traffic allocation. Confirm deployed source is the approved release commit and record rollback target. Do not deploy as part of this evidence-gathering step. | OPEN — source-to-runtime chain missing |
| PROD-006 | P0 | CI preview configuration | PR #270 checks all failed; Workers Builds check reported preview creation failure because configured Worker script name did not exist in the account. The check referenced `agente-os-15-5`, while the observed production Worker name differs. This mismatch is confirmed; it is not proven to explain every failing check. | Reconcile CI preview script naming and environment mapping with actual intended Worker resources; run a non-production PR validation; retrieve and classify every failed check log; require green mandatory checks before merge. Do not modify production Worker names to satisfy CI. | OPEN — CI preview blocker |
| PROD-007 | P0 | Branch governance | `main` API inspection reported branch protection as disabled; branch protection endpoint did not provide a verifiable policy. | Configure and independently verify required status checks, review rules, stale approval dismissal, restricted force-push/deletion, and admin bypass policy appropriate to the private repo. Preserve emergency access under documented controls. | OPEN — enforcement unverified |
| PROD-008 | P1 | Durable signer / Decision Certificates | Audit identified a contract mismatch between ML-DSA signing paths and Ed25519 verifier acceptance, plus incomplete durable issuer/key identity linkage. A persistence error path may allow a certificate result without confirmed durable persistence. | Define one explicit versioned signing/verification contract; stable `issuer_id` and `key_id`; persist-before-issue; fail closed on persistence/KMS errors; independent verifier tests for valid, altered, unknown, revoked, expired, and unsupported algorithms; no silent downgrade. | OPEN — trust contract incomplete |
| PROD-009 | P1 | KMS / Q0.5 trust fabric | AWS KMS use was authorized previously, but live production KMS custody/integration was not demonstrated. Q0.5 identity lifecycle code exists in main, but live issuer-identity binding was not observed. | Verify KMS key ownership, policies, signing operation, audit trail, rotation/revocation, recovery and least privilege without exposing key material. Prove issuer identity persistence and trust-bundle distribution end to end. Unit tests alone are insufficient. | OPEN — live integration unverified |
| PROD-010 | P1 | AUPC production path | Prior AUPC adversarial and OTS/Bitcoin regtest milestones are documented, but current live production receipt/proof/identity resource bindings were not all observed. | Prove production issuance, durable receipt storage, proof retrieval, independent verification, key lifecycle and fail-closed behavior using approved production-safe test vectors. Verify all required bindings before declaring AUPC operational. | OPEN — historical tests do not prove live path |
| PROD-011 | P1 | Vector/RAG and ETL | Production Vectorize binding was absent in live binding inventory; code paths for ETL/RAG depend on DB and Vectorize. | Verify index existence, dimensions/model compatibility, binding, ingestion producer/consumer, retries, idempotency, dead-letter handling, retrieval quality and tenant isolation in isolated staging; then obtain approval for production enablement. | OPEN — end-to-end not proven |
| PROD-012 | P1 | Queue / workflow durability | Queue consumers and workflow declarations exist, but end-to-end producer/consumer, retry, DLQ, recovery, and replay evidence was incomplete. JOURNAL binding was not observed in live production. | Test each production-relevant queue and workflow in isolated staging: enqueue, consume, retry, poison message/DLQ, idempotency, lease expiry, worker recovery, cancellation, audit trail and replay. Verify journal persistence where required. | OPEN — integration evidence incomplete |
| PROD-013 | P1 | Backup / archive / disaster recovery | R2 account/resource inventory could not be verified through the available API path (Cloudflare returned feature/account error); no verified backup/restore drill, retention, RPO or RTO evidence was available. | Confirm archive resource availability and permissions; define backup scope, encryption, retention, immutability and restore ownership; execute a documented restore drill in a safe environment; measure and approve RPO/RTO. | OPEN — recovery unproven |
| PROD-014 | P1 | Observability | Logs were enabled, but tracing and observability settings were disabled in the observed production configuration; Analytics Engine binding existed but successful writes/queries were not proven. | Demonstrate correlated structured logs, traces, metrics, alert delivery, retention, access controls and dashboard freshness. Verify Analytics Engine write/query with evidence; ensure sensitive values are redacted. | OPEN — partial |
| PROD-015 | P1 | Security test coverage | A previous security test failure involved issuer identity history authorization: expected 403 but operation was allowed. PR #268 was reported merged as a fix; current main test and runtime behavior must be revalidated. | Run complete current security suite on main; specifically prove role matrix, tenant isolation, issuer-history access, sensor/admin/payment key separation, route boundaries and fail-closed AUPC paths. Preserve test output and commit SHA. | OPEN — revalidation required |
| PROD-016 | P1 | Supply-chain assurance | Main commit `595585fd9fdd6992f652eed34b9f8e5351f389a8` independently verified as SLSA Build Level 3 (spec v1.0) on 2026-12-14; scheduled OTS external anchor failure remains unresolved. | Preserve successful evidence; resolve scheduled anchor failure from logs; verify provenance subject matches any deployed artifact before release. | PARTIAL — main SLSA L3 verified; external anchor follow-up OPEN |
| PROD-017 | P1 | Security assurance / independent test | No completed independent penetration test evidence was established in this audit. | Scope and complete an independent security assessment of external attack surface, authn/authz, tenant boundaries, secrets, data flows and operational controls; triage findings; retest fixes; retain signed report and remediation evidence. | OPEN — external assessment pending |
| PROD-018 | P2 | Incident response | Runbook exists, but named responders/contact paths and a completed tabletop exercise were not verified. | Define on-call roles, escalation paths, severity matrix, evidence preservation, communications, recovery authority and conduct a tabletop exercise with tracked actions. | OPEN |
| PROD-019 | P2 | Privacy / data governance | Data inventory, retention, privacy/DPA and legal/compliance artifacts were incomplete or not verified as final. | Complete data-flow and data-classification inventory, retention/deletion schedule, processor/subprocessor register, DPA/privacy notices and jurisdictional review for the actual launch scope. | OPEN |
| PROD-020 | P2 | Security disclosure / ownership | Safe-harbor/security contact details and some ownership metadata were incomplete or unverified. | Publish an appropriate security reporting channel and safe-harbor policy; assign owners to critical systems and controls; verify contact reachability. | OPEN |
| PROD-021 | P2 | Documentation consistency | Some assurance documentation was stale or contradicted repository evidence (e.g. LICENSE and package-lock presence). | Reconcile assurance documents against repository and live evidence; include version, date, owner, status, evidence link, limitations and acceptance criteria. No unsupported compliance or certification claims. | OPEN |

## 5. Recommended execution sequence

Work one gate at a time. The sequence below is a dependency order, not authorization to make live changes.

### Gate A — Identity and environment safety
1. PROD-001 credential state reconciliation (read-only verification first).
2. PROD-002 staging/production isolation.
3. PROD-003 D1 schema and migration inventory.
4. PROD-004 resource/binding dependency matrix.

**Exit criteria:** no unresolved credential-type contradiction; staging demonstrably isolated; database schema/migration state understood; all required resources classified as present, absent, or intentionally optional.

### Gate B — Release and CI integrity
5. PROD-005 deployed artifact traceability.
6. PROD-006 CI preview configuration.
7. PROD-007 branch governance.

**Exit criteria:** exact deployed source mapping; PR validation succeeds in the intended isolated environment; required branch checks are enforced.

### Gate C — Trust and execution correctness
8. PROD-008 durable signer and certificate contract.
9. PROD-009 KMS and Q0.5 integration.
10. PROD-010 AUPC live path.
11. PROD-011 ETL/RAG.
12. PROD-012 queues and workflows.
13. PROD-015 complete security regression suite.

**Exit criteria:** issuance and execution are durable, independently verifiable, tenant-safe, and fail closed; required asynchronous paths pass integration tests.

### Gate D — Recoverability and assurance
14. PROD-013 backup/restore and RPO/RTO.
15. PROD-014 observability.
16. PROD-016 supply-chain assurance.
17. PROD-017 independent security assessment.

**Exit criteria:** operations can detect, investigate, restore and independently verify the deployed system; unresolved risks are explicitly accepted or closed.

### Gate E — Operational/legal acceptance
18. PROD-018 incident response.
19. PROD-019 privacy/data governance.
20. PROD-020 disclosure and ownership.
21. PROD-021 documentation consistency.

**Exit criteria:** named operational ownership, tested response process, complete launch-scope legal/privacy documentation, and evidence-backed claims.

## 6. Evidence record template

For each register item, append an evidence entry; do not replace historical evidence.

- **Finding ID:**
- **Verification date/time (UTC):**
- **Environment/resource:**
- **Repository commit / deployment version:**
- **Evidence source:** (workflow run, test output, Cloudflare resource view, signed report, etc.)
- **Observed result:**
- **Limitations / unresolved questions:**
- **Change performed:** (none unless explicitly approved)
- **Test and independent verification:**
- **Reviewer / approver:**
- **Acceptance decision:** OPEN / BLOCKED / VERIFIED / RISK-ACCEPTED
- **Evidence links:**

## 7. Production acceptance rule

ASTON OS 15.5 remains **NO-GO** until all P0 items are VERIFIED, all P1 items are VERIFIED or explicitly risk-accepted by the project owner with documented compensating controls, and P2 items required for the intended launch scope are complete. A risk acceptance cannot override a known credential exposure, unsafe environment sharing, failed authorization boundary, or missing data-integrity control.

Final release requires a separate production-readiness review tied to an immutable commit and artifact digest, explicit approval, deployment evidence, post-deployment verification, and a tested rollback path.

## 8. Audit limitations

This register reflects a read-only engineering audit snapshot dated 2026-12-11. It is not a line-by-line certification, formal penetration test, legal opinion, or proof that every issue remains unchanged at the time of execution. Some Cloudflare API surfaces were unavailable or inconsistent; those findings remain unverified rather than being inferred. Re-check current state before taking action.

## 9. Evidence addendum — SLSA verification on main (2026-12-14)

- **Finding ID:** PROD-016
- **Verification date/time (UTC):** 2026-12-14 12:02:20–12:02:58 UTC
- **Environment/resource:** GitHub Actions, private repository, branch `main`
- **Repository commit:** `595585fd9fdd6992f652eed34b9f8e5351f389a8` (merge commit for PR #304)
- **Workflow run:** [Supply Chain Assurance #49281600741](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/49281600741)
- **Jobs:** dependency audit/SBOM/Worker bundle — SUCCESS; signed SLSA provenance — SUCCESS; independent SLSA verification — SUCCESS.
- **Verifier result:** `PASS`; **SLSA Build Level 3 (spec v1.0)**. Core controls passed: source repository match (L1), trusted builder, builder identity binding, L2 provenance completeness, invocation ID and resolved dependencies (L3). Signature requirement remained enabled; trusted builder allowlist and Sigstore signer checks remained enabled.
- **Builder ID:** `https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/.github/workflows/supply-chain-assurance.yml@refs/heads/main`
- **Provenance predicate:** `https://slsa.dev/provenance/v1`; build type `https://slsa.dev/buildtypes/watcher/v1`.
- **Artifact IDs:** provenance ZIP `16749430866`; build evidence ZIP `16747758993`.
- **Artifact ZIP SHA-256:** provenance `7fc4499fea3d0293e9011a340ebd249cd369b3d8c2aed858b6883b1449730ef8`; build evidence `9703878b4774b0164c110a1976922b1ecced723ee05c77e18030c11c9b3e0511`.
- **Provenance envelope SHA-256:** `2dcc9fe791feb8639ae6c7a127b2f67bf0bbf008198f34544d26c52764b88c05`.
- **Verified subject SHA-256 digests:**
  - `aston-sbom.spdx.json`: `2087f251a5bbc4d89c46352b9c48093199644914ec4d62b864bfa040193ae64d`
  - `aston-sbom.spdx.json.sha256`: `f8399658a33186d1e9b501283adccec5aef2c79c5f769493ce442ff5cf4649f9`
  - `aston-worker-bundle/README.md`: `906bf5157173b74db1ea975511cd8de47b5efd7d6d3c150bb72f10cfb8f5eb08`
  - `aston-worker-bundle/index.js`: `7bcc80ae3c73e1d318050f2f3cf81725e4a4a57a84441e3cf79b3a0a2eca99e9`
  - `aston-worker-bundle/index.js.map`: `450fd65c6bd59dc6ecc01e9952db92b72b8610b9c87897ebd30155a087b9feda`
  - `aston-worker-bundle.sha256`: `7307e60f7dde89919ba26e5fb83b6f20350967e6d6fb4d335d0ebcc22ecb1295`
- **Observed result:** all six subjects matched their artifact digests; Sigstore certificate and transparency-log verification material were present in the provenance bundle.
- **Limitations:** this verifies build provenance for the merge commit. It does not prove a production deployment or deployed-artifact identity. Scheduled external OTS anchoring remains a separate unresolved follow-up.
- **Change performed:** documentation-only evidence entry; no runtime, infrastructure, database, secret, or deployment changes.
- **Acceptance decision:** PARTIAL — SLSA Build Level 3 independently verified on main; PROD-016 remains open for external anchor follow-up.

## 10. Change history

| Version | Date | Change |
|---|---|---|
| 1.0.0 | 2026-12-11 | Initial master register created from the read-only production-readiness audit. |


## 10. Live Cloudflare evidence addendum — staging isolation inventory (2026-12-14)

**Verification window:** 2026-12-14 15:26 UTC (read-only Cloudflare API and D1 Studio inspection).  
**Account scope:** the existing ASTON Cloudflare account.  
**Change boundary:** no Cloudflare resources, bindings, secrets, routes, databases, queues, or deployments were modified. No secret values were read.

### Confirmed runtime identity and isolation findings

- The deployed Worker `aston-engineering-api-staging` exists (deployment ID `fa78eabb-2ad0-40e8-803a-fc3f6381e144`) and its live `DB` binding points to `db1` (database ID `04ef0fcc-cf13-494c-8752-a300d6e6fe90`).
- The production Worker `agente-os-15-5-hector-zapata` also has `DB → db1`. Production binding was inspected only and left unchanged. Therefore PROD-002 remains a confirmed P0 isolation blocker.
- Exact Worker searches returned no deployed Worker for `aston-os-21x-audit-only-staging`, `aston-os-21x-audit-staging`, or `aston-os-15-5-integration-staging`. The source-level audit-only deployment workflow/config is not evidence that Profile A is deployed. The integration profile is not deployed.
- The existing `aston-engineering-api-staging` Worker has no bound secrets according to the secret-name inventory. The production Worker secret-name inventory returned `AUDIT_SECRET` only. Secret values were not requested or exposed by this inventory.
- The deployed production Worker is connected to eight Durable Object namespaces (SafetyInterlock, MissionBrain, AgentNode, Supervisor, SessionMemory, GraphResolver, SimulationTwin, ReplayGuard). The account namespace inventory did not show separate integration-staging namespaces.

### D1 catalog evidence

Direct read-only D1 Studio catalog queries returned:
- `aston-rag-staging-db`: 21 application tables.
- `db1`: 2 application tables (`aston_engineering_audit`, `aston_engineering_tasks`).
- `aston_vbc_registry`: 3 application tables.
- `d1-aston`: 0 application tables.

The D1 account-list metadata reported deprecated `num_tables: 0` for these resources; direct `sqlite_master` catalog results are the evidence used for the table counts above. The 21-table candidate is separate from `db1`, but table counts do not prove runtime query compatibility, migration parity, or ownership approval. PROD-003 remains OPEN.

### Queue topology evidence

- The account inventory returned seven Queues.
- `aston-global-queue-preview` has one configured consumer: production Worker `agente-os-15-5-hector-zapata`; no producer was listed for this queue.
- `aston-global-queue` has the production Worker as both producer and consumer.
- The live production Worker diagram also showed the Preview queue as an incoming relationship. Do not attach it to integration staging.
- Other queues in the account inventory also have production consumers. No dedicated integration queue/consumer was identified or provisioned. PROD-012 remains OPEN.

### Vectorize evidence

- `aston-rag-staging-index` exists with 1024 dimensions and metric `cosine`.
- Its live index info reports `vectorCount: 0`.
- Embedding model/version compatibility and tenant-filter behavior were not established by the index metadata. It is not accepted as a ready RAG integration resource. PROD-011 remains OPEN.

### Updated register disposition

| Finding | Updated evidence disposition | Status |
|---|---|---|
| PROD-002 | Shared `db1` binding is confirmed for production and deployed staging candidate; approved audit-only and integration Worker identities are absent from the account search. | OPEN — confirmed P0 blocker |
| PROD-003 | Current D1 catalogs enumerated; schema/query/migration compatibility still unproven. | OPEN |
| PROD-011 | Candidate Vectorize index exists but contains zero vectors; model compatibility and isolated binding unproven. | OPEN |
| PROD-012 | Preview queue consumer is production; no dedicated integration queue found. | OPEN |
| PROD-004 | Production binding inventory refreshed; required resource/code dependency matrix and live end-to-end tests remain incomplete. | OPEN |

**Decision:** production remains **NO-GO**. Integration staging remains **NOT PROVISIONED / NOT DEPLOYED**. Audit-only staging remains **NOT DEPLOYED / NOT VERIFIED**. Do not change the deployed staging candidate's D1 binding or deploy either profile until a reviewed isolated configuration, resource ownership, route/secret boundaries, and rollback plan are accepted under a separate explicit release approval.


## 11. D1 schema and staging-config validation addendum — 2026-12-14

**Verification:** read-only D1 Studio catalog inspection and repository source comparison. No D1 writes or migrations executed.

### D1 schema findings

- The canonical `schema.sql` contains 21 application tables and 21 indexes (42 schema objects).
- `migrations-staging/0001_staging_baseline.sql` contains the same 42 objects; normalized CREATE TABLE/INDEX definitions match the canonical source exactly.
- Live `aston-rag-staging-db` contains the same 21 application table names and 21 expected application indexes, plus Cloudflare's internal `_cf_KV` table.
- Live `db1` contains only `aston_engineering_audit` and `aston_engineering_tasks` plus Cloudflare's internal `_cf_KV`; it is not a candidate for ASTON RAG schema.
- The live staging catalog query did not find a `d1_migrations` table. Therefore migration-history provenance is not established, even though the current application table/index inventory aligns with the canonical baseline. Do not infer that Wrangler has safely applied this migration or that a migration ledger exists.
- No data rows, production data, or migration statements were read or changed.

**Disposition:** the staging D1 schema shape is a promising candidate match to the canonical baseline, but migration history and non-destructive upgrade behavior remain unverified. PROD-003 stays OPEN pending a documented migration ledger/ownership check and a safe rehearsal in a disposable isolated D1.

### Staging config safety finding

- The tracked `wrangler.staging.toml` declares `aston-global-queue-preview` as both producer and consumer.
- Live Cloudflare inventory shows that queue has the production Worker as its configured consumer. This contradicts the file's comments claiming a dedicated isolated Preview queue.
- Therefore `wrangler.staging.toml` is **NOT SAFE TO DEPLOY** as an isolated integration/staging profile. Do not deploy it, and do not attach its queue to any staging Worker until a separately owned queue and producer/consumer contract are provisioned and verified under explicit approval.
- The audit-only profile is a separate configuration and is not evidence of a deployed Worker.

**Disposition:** PROD-002 and PROD-012 remain OPEN. No configuration or remote resource was changed in this verification.


## 12. Live Cloudflare evidence addendum — PROD-002 isolation recheck (2026-12-15)

**Verification window:** 2026-12-15 03:32 UTC. **Method:** read-only Cloudflare Worker architecture diagrams, Worker script settings, D1 inventory, Queue inventory, Durable Object namespace inventory, and repository configuration comparison. **Changes:** none. No deployments, binding edits, migrations, queue messages, secret values, or production data access were performed.

### Live Worker and D1 binding result

- Production Worker `agente-os-15-5-hector-zapata` is deployed (deployment `9b1e3003-245a-4e0b-8ad7-b0c70638a4df`) and its live `DB` binding points to `db1` (`04ef0fcc-cf13-494c-8752-a300d6e6fe90`). This binding was not modified.
- Deployed candidate `aston-engineering-api-staging` (deployment `fa78eabb-2ad0-40e8-803a-fc3f6381e144`) also has live `DB → db1` with the exact same database UUID. Its architecture scan showed no Queue or Durable Object resource bindings. Its workers.dev endpoint is disabled.
- Therefore the currently deployed staging candidate is **not isolated** and remains a confirmed **P0 blocker**. Do not use it for staging tests or deploy additional functionality to it.
- D1 inventory confirms a separate database `aston-rag-staging-db` (`457d72d6-388b-4dad-bdd0-b32d3e905e00`) exists. The intended staging config references this ID, but its existence does not change the live binding of the already deployed candidate.

### Queue isolation

- Dedicated queue `aston-os-15-5-integration-staging` exists (ID `a6985d0c24404786a23bdb2b20337e0f`) and currently has zero producers and zero consumers.
- The production Worker remains connected to `aston-global-queue` as producer and consumer, and is the configured consumer of `aston-global-queue-preview` plus other production queues. Do not attach staging to any of those queues.
- The dedicated queue is an available isolated resource, but no staging Worker is connected to it. Queue isolation is therefore provisioned at resource level, not yet proven end-to-end.

### Durable Objects and candidate configurations

- Live Durable Object namespace inventory lists eight namespaces, all owned by the production Worker. No separate staging namespaces were returned.
- `wrangler.staging.toml` defines the intended Worker `aston-os-21x-audit-staging`, dedicated D1 `aston-rag-staging-db`, dedicated Vectorize `aston-rag-staging-index`, dedicated integration queue, and three Worker-scoped Durable Object classes. This is source intent only; no live deployment or namespaces were verified for this Worker.
- `wrangler.audit-only-staging.toml` defines `aston-os-21x-audit-only-staging` with no D1, Queue, R2, Vectorize, or session bindings. This is also source intent only; no live deployment was established in this audit.
- The production Worker script settings report traces disabled; the existing staging candidate has observability settings unset. These settings do not change the isolation decision.

### PROD-002 disposition

**Status: OPEN — confirmed P0 blocker.** The existing deployed staging candidate shares production D1. The separate staging D1 and integration queue exist, but the intended staging Worker and its isolated Durable Object namespaces are not deployed/verified. The audit-only profile is not deployed/verified. No safe end-to-end staging environment currently exists.

**Required next acceptance evidence:** (1) reconcile or retire the shared-DB staging candidate only under a separately approved change plan; (2) verify intended staging Worker name and all live binding IDs against dedicated D1, queue, Vectorize and staging-only DO namespaces; (3) prove no production D1/queue/DO bindings or routes are reachable from staging; (4) run isolated integration tests and retain deployment/version evidence; (5) document rollback. No deployment or remote mutation is authorized by this audit.
