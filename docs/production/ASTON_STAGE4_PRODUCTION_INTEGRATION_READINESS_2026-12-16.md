# ASTON OS 15.5 — Stage 4 Production Integration Readiness

**Date:** 2026-12-16  
**Scope:** read-only Cloudflare live-state and repository configuration reconciliation.  
**Disposition:** OPEN — no production changes, deployments, secret rotations, or queue writes performed.

## Evidence captured

### Worker and configuration
- Worker: `agente-os-15-5-hector-zapata`.
- Live Worker settings report D1 binding `DB` to production database ID `04ef0fcc-cf13-494c-8752-a300d6e6fe90`.
- Live settings report `ETL_QUEUE` bound to `aston-global-queue`.
- Live settings report the `OBSERVABILITY` Analytics Engine dataset `Engine-Analilycs`.
- Live Worker bindings include the seven existing Durable Object namespaces: `AGENT`, `GRAPH`, `MISSION`, `REPLAY_GUARD`, `SAFETY`, `SESSION`, `SIMULATION`, and `SUPERVISOR`.
- Live Worker settings do not show `AUPC_RECEIPTS` or `SOVEREIGN_ISSUER_IDENTITIES`, although both are declared in the current `wrangler.toml` and typed in `src/types.ts`. The live Worker is therefore behind the repository configuration for these bindings.
- Live settings do not show a `VECTORIZE` binding.
- Repository `wrangler.toml` intentionally leaves the production Vectorize binding commented out because no production index has been provisioned. The only Vectorize index returned by the account inventory is `aston-rag-staging-index`; it must not be attached to production.
- The repository declares `RECOVERY_WORKFLOW`; Cloudflare reports `aston-recovery-workflow` registered against this Worker. The instance counters were all zero at the time of inspection.

### Queue inventory
- `aston-global-queue`: one Worker producer and one Worker consumer, both associated with the ASTON Worker; this is the configured `ETL_QUEUE`.
- `aston-intent-queue` and `aston-missions-queue`: consumers exist, but the queue inventory reports no producers.
- `aston-cola`: consumer exists, no producer reported.
- `aston-global-queue-preview` and `aston-os-15-5-integration-staging`: no producer or consumer reported.
- No messages were sent and no queue configuration was changed. Queue inventory does not prove successful end-to-end processing.

### Observability and credential exposure
- Worker observability is disabled; logs are enabled and persisted, but traces are disabled.
- The live Worker settings expose an `API_KEY` as a `plain_text` binding. Its value is intentionally omitted from this report. Treat this as a security finding: the credential should be moved to a Worker secret and rotated through an explicitly approved change window. No rotation or secret mutation was performed.

### Code-level fail-closed behavior
- `src/etl.ts` requires both `DB` and `VECTORIZE`; it retries messages when either is absent.
- `src/routes/proof.ts` fails closed with 503 when `AUPC_PROOF_SOURCE`, `AUPC_RECEIPTS`, or AUPC signing configuration is unavailable.
- `src/routes/issuer-lifecycle.ts` fails closed with 503 when `SOVEREIGN_ISSUER_IDENTITIES` is unavailable.
- `src/types.ts` declares additional service bindings for the proof source, trust registry, timestamp verifier, decision-certificate signer, and archive. Their production endpoints/resources and trust configuration have not yet been evidenced.

## Required remediation sequence

1. **Credential containment (security gate):** approve a maintenance window; replace the live plaintext `API_KEY` with a Worker secret, rotate the credential, and verify consumers. Do not place the secret in Git, logs, PR text, or this report.
2. **Provision production Vectorize:** identify/approve the intended production index name, embedding dimensions and metric; provision separately from staging; verify dimensions against the configured embedding model before adding the production binding.
3. **Reconcile Durable Object bindings:** deploy the already-declared `AUPC_RECEIPTS` and `SOVEREIGN_ISSUER_IDENTITIES` bindings only after confirming namespace lifecycle and migration safety against the live Worker.
4. **Resolve AUPC trust services:** identify and independently verify the proof-source, trust-registry, timestamp-verifier, signing service and archive endpoints/credentials. Keep issuance fail-closed until each trust dependency passes.
5. **Resolve DecisionCertificate signing:** verify KMS/HSM signer, pinned public key, issuer/key IDs, and archive bucket; do not issue production certificates before the complete path is tested.
6. **Queue reconciliation:** document the intended producer/consumer topology for intent, missions and ETL; add no producers or send test messages until message contracts and idempotency/tenant isolation are confirmed.
7. **Enable observability safely:** enable trace collection with an approved sampling/redaction policy and verify trace correlation without logging secrets or sensitive payloads.
8. **Release proof:** compare current `main` commit, Worker uploaded version, deployment and bindings; perform controlled non-destructive health checks and a documented end-to-end test plan before any production deployment.

## Acceptance criteria
- No production binding points to a staging resource.
- All required production bindings exist and match the intended resource IDs.
- API credentials are secrets, not plaintext vars, and rotation is verified.
- Vectorize dimensions/model/metric are compatible and tenant namespaces are enforced.
- AUPC trust chain and DecisionCertificate signing/archive pass independent positive, negative, stale and unavailable-dependency tests.
- Queue producer/consumer topology is intentional and an isolated end-to-end ETL test succeeds.
- Logs/traces are available with redaction and correlation.
- Deployment commit, artifact/version and live Worker configuration are traceable.

## Change boundary
This branch records evidence and a safe remediation sequence only. It does not change Worker code/configuration, Cloudflare resources, D1, queue contents, secrets, traffic, or production deployment. Each live change requires its own explicit approval.
