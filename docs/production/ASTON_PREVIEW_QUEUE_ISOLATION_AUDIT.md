# ASTON OS 15.5 — Production Preview queue isolation audit

**Verification date:** 2026-12-15  
**Baseline commit:** `a36b8ece46c81691b383eb6f6653e09f38d22a08`  
**Status:** READ-ONLY AUDIT COMPLETE / PREVIEW ISOLATION NOT VERIFIED  
**Permanent Worker:** `agente-os-15-5-hector-zapata`  
**Queue under review:** `aston-global-queue-preview`  
**Scope:** Repository configuration and Cloudflare queue topology. No runtime or infrastructure changes are authorized by this document.

## 1. Executive result

The production Worker has Preview URLs enabled. The production Wrangler profile declares a Preview producer binding named `ETL_QUEUE` targeting `aston-global-queue-preview`. A read-only Cloudflare queue inspection reported:

- zero configured producers;
- one configured consumer: `agente-os-15-5-hector-zapata`;
- current backlog: zero.

The consumer relationship creates a production coupling to the Preview-named queue. The available evidence does **not** establish that Preview traffic is currently producing messages, nor does a zero backlog establish that the queue is unused or safe to detach.

**Decision: Preview isolation remains NOT VERIFIED. Do not activate, test, detach, delete, or repurpose this queue as part of staging. Do not remove the production consumer.**

## 2. Repository evidence

### 2.1 Production Wrangler profile

At the baseline commit, `wrangler.toml` contains:

```toml
[[queues.producers]]
binding = "ETL_QUEUE"
queue = "aston-global-queue"

[[previews.queues.producers]]
binding = "ETL_QUEUE"
queue = "aston-global-queue-preview"
```

The same file defines Preview overrides for D1 and Vectorize, including the dedicated staging D1 identity. This is source configuration, not proof of the exact runtime Preview environment or active message flow.

### 2.2 Application send paths

Repository search identifies ETL send paths using `env.ETL_QUEUE.send(...)` in:

- `src/etl-ingest.ts`
- `src/routes/v21.ts`

The presence of these code paths proves that the application can send through the bound queue when the relevant route executes. It does not prove that a Preview request has executed or produced a message during the audit window.

### 2.3 Staging profile

`wrangler.staging.toml` declares the dedicated queue `aston-os-15-5-integration-staging`. It must remain separate from `aston-global-queue-preview`. The profile is not permission to deploy staging, and live end-to-end staging isolation has not been established by this audit.

### 2.4 Related CI guard

Open PR #313 (`test(staging): enforce PROD-002 config isolation guard`) adds static configuration validation that rejects use of the shared Preview queue in the integration-staging profile. Its existence or test result does not establish live Cloudflare isolation, and it does not itself resolve production Preview topology.

## 3. Cloudflare evidence

Read-only inspection of queue `aston-global-queue-preview` reported:

| Property | Observed result |
|---|---|
| Configured producers | 0 |
| Configured consumers | 1 |
| Consumer | `agente-os-15-5-hector-zapata` |
| Backlog at inspection | 0 |

The production Worker script settings separately reported Preview URLs enabled.

**Limitations:** queue topology and point-in-time backlog are not traffic history. The audit did not send test messages, consume messages, activate Preview, or inspect application payloads. It did not prove absence of external Preview callers, future scheduled use, or dormant dependencies.

## 4. Risk statement

The Preview producer declaration and the production Worker consumer relationship form an environment-boundary ambiguity. If Preview produces messages into a queue consumed by the permanent Worker, Preview-originated work could enter a production processing path. This is a credible isolation risk even though no producer was listed and the observed backlog was zero.

Do not infer that the queue is disposable. The permanent Worker is its configured consumer, so removing that consumer or changing the queue topology could affect production processing if messages are produced later or through a configuration path not represented in the producer inventory.

## 5. Required acceptance evidence before any change

1. **Confirm intended Preview policy.** Decide whether production Preview URLs are required. This decision must be recorded before proposing a configuration change.
2. **Establish traffic/dependency evidence.** Review available invocation, queue operation, and deployment telemetry for Preview-specific use. Distinguish missing telemetry from proof of no use.
3. **Map all producers and consumers.** Reconcile Cloudflare live queue topology with every tracked Wrangler profile, workflow, and application send path. Identify any external producer not represented in the repository.
4. **Define isolation.** If Preview is retained, it must use resources and queue consumers isolated from production. If Preview is retired, prepare a reviewed, reversible change plan that preserves the production ETL queue and its required consumer.
5. **Validate statically and independently.** Run the relevant configuration guard and CI checks; inspect the exact diff and confirm no production bindings or unrelated resources changed.
6. **Obtain explicit operation approval.** Any change to Preview URL settings, Worker bindings, queue producer/consumer configuration, deployment, or queue resources requires separate explicit approval for that exact operation.
7. **Post-change verification.** If later approved and performed, verify the intended live Preview state, production ETL path, queue topology, and rollback procedure. A successful CI run alone is insufficient.

## 6. Prohibited actions under this audit

This document does not authorize:

- disabling or enabling Preview URLs;
- removing the Preview producer declaration;
- changing or removing the production Worker queue consumer;
- deleting, pausing, purging, or renaming any queue;
- sending test messages or changing consumer settings;
- deploying any Worker or Wrangler profile;
- changing production Worker code, bindings, secrets, D1, Durable Objects, routes, DNS, R2, or Vectorize;
- merging PRs.

## 7. Audit change record

- Repository content changed by this PR: this document only.
- Cloudflare changes: none.
- Worker deployments: none.
- Queue messages or consumer changes: none.
- D1 reads/writes/migrations: none.
- Secrets or credentials: none.
- Production source/configuration changes: none.

## 8. Conclusion

**Preview URLs:** enabled at the time of inspection.  
**Preview queue:** one production consumer, no configured producer, zero backlog at the point-in-time inspection.  
**Environment isolation:** NOT VERIFIED.  
**Production queue dependency:** must be preserved until independently disproven and an approved change plan exists.  
**Production readiness:** remains NO-GO pending the separate production closure gates.

This audit is a documentation record, not an implementation or certification of Preview isolation.
