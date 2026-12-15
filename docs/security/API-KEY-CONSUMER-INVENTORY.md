# ASTON OS 15.5 — API_KEY consumer inventory

**Evidence basis:** source inspection of current `main` plus a refreshed read-only metadata snapshot of all deployed Workers on 2026-12-15. See the dated evidence addendum below.  
**Scope:** source-code references and deployed binding names/types only. External client inventory remains incomplete.  
**Safety:** no credential values were copied into this document; no secrets were changed, rotated, or deployed.

## Executive finding

The privileged `API_KEY` has two confirmed runtime consumers in current source:

1. `src/auth.ts` — administrative Bearer authentication.
2. `src/auth.ts` — legacy `X-Sensor-Key` fallback when `SENSOR_API_KEY` is not configured.

`src/mcp/governance.ts` has an indirect dependency on whether `env.API_KEY` is configured and calls the central authenticator.

**Correction to the earlier inventory:** current `src/economy/x402.ts` does **not** accept `API_KEY` as payment. It accepts a distinct `PAYMENT_API_KEY` through `X-Payment-Key`, and explicitly rejects equality with the privileged or sensor key. The earlier statement that the privileged Bearer key satisfied the payment gate was stale/incorrect for the current source. Do not use it as a basis for rotating or modifying the payment flow.

## Current deployed binding metadata (primary Worker)

A read-only Cloudflare settings query returned binding names and types only. It did not request or record credential values.

| Binding | Observed type | Rotation relevance |
|---|---|---|
| `API_KEY` | `plain_text` | Privileged credential; must be replaced with a Worker secret |
| `SENSOR_API_KEY` | Not present | Legacy sensor fallback is currently available in code |
| `PAYMENT_API_KEY` | Not present | Dedicated payment-key path is not configured in this Worker snapshot |
| `AUDIT_SECRET` | `secret_text` | Separate secret; out of scope |

The primary Worker settings response contained a plain-text `API_KEY` binding. Its value is intentionally not reproduced, hashed, or stored here. Treat it as potentially exposed.

The absence of `SENSOR_API_KEY` in the binding metadata does not prove any specific sensor is using the fallback; it means the deployed Worker has not established a dedicated sensor binding in the inspected snapshot.

## Runtime consumer matrix

| # | File / symbol | Classification | Credential behavior | Effective behavior / risk |
|---|---|---|---|---|
| 1 | `src/auth.ts` — `authenticate()`, Bearer branch | Direct authentication consumer | `Authorization: Bearer <API_KEY>` | Produces `admin` + `executor`, tenant `default`, confidential clearance, sovereign plan. Privileged path. |
| 2 | `src/auth.ts` — `authenticate()`, sensor branch | Legacy fallback consumer | `X-Sensor-Key` accepts `SENSOR_API_KEY`; if absent, falls back to `API_KEY` | Produces sensor-only identity, tenant `ops`, sensor role. This fallback must remain until sensor clients are inventoried and migrated. |
| 3 | `src/auth.ts` — dedicated sensor branch | Direct authentication consumer | `X-Sensor-Key: <SENSOR_API_KEY>` | Sensor-only identity. Equality with `API_KEY` fails closed. Dedicated sensor key is not accepted as Bearer admin authentication. |
| 4 | `src/economy/x402.ts` — `paymentSatisfied()` | Separate payment-entitlement consumer | `X-Payment-Key: <PAYMENT_API_KEY>` | Accepts only the dedicated payment key (when configured and distinct), demo proof, or explicitly public free-tier headers. Does not accept `Authorization: Bearer <API_KEY>`. |
| 5 | `src/mcp/governance.ts` | Indirect configuration dependency | Calls `authenticate(req, env)`; checks `!env.API_KEY` for minimal-profile exception | Behavior depends on whether the privileged key is configured; not a second key validator. |
| 6 | `tests/auth-sensor-key.test.mts`, `tests/x402-payment-key.test.mts` | Regression tests only | Test fixture values | Not deployed consumers. |

## Classification

- **Direct privileged authentication:** `src/auth.ts` Bearer branch.
- **Legacy sensor fallback:** `src/auth.ts` sensor branch.
- **Indirect dependency:** `src/mcp/governance.ts`.
- **Separate payment path:** `src/economy/x402.ts` uses `PAYMENT_API_KEY`; it does not use the privileged API key in current source.
- **External consumers:** unknown until operational inventory is completed.

## Rotation blockers

### P0 — privileged API key

- Deployed binding type is `plain_text`, not `secret_text`.
- Treat the credential as potentially exposed.
- The replacement must be stored as a Cloudflare Worker secret.
- Every privileged Bearer client must be identified and updated before the old credential is revoked.

### P0 — sensor compatibility

- Deployed metadata did not show a dedicated `SENSOR_API_KEY` binding.
- The code therefore retains a legacy fallback to `API_KEY`.
- External sensor devices, gateways, and collectors are not enumerated by repository search.
- Do not revoke the old key until sensor owners confirm migration to a distinct sensor secret and successful sensor-only authentication.

### P1 — payment key

- Deployed metadata did not show a `PAYMENT_API_KEY` binding.
- Current payment code is separate from privileged authentication.
- Keep payment behavior unchanged during API key rotation. If payment-key entitlement is needed, treat its configuration as a separate change with its own owner and approval.

## External consumer inventory — still required

| Consumer class | Current evidence | Required evidence |
|---|---|---|
| Primary Worker privileged callers | Source contract known; external callers not enumerated | Owner, environment, endpoint, auth header, update mechanism, last successful use |
| Sensor agents / collectors | Dedicated binding absent in inspected snapshot; fallback exists in source | Device/agent inventory, owner, version, `X-Sensor-Key` support, migration confirmation |
| CI workflows / release scripts | Test fixtures and documentation found; active production use not established | Workflow and environment-secret references, deployment ownership |
| Operator scripts / cron | Unknown | Deployed automation inventory and owners |
| Shopify/browser code | No proof of active privileged-key use | Verify no privileged secret is present in browser/theme code or app settings |
| Third-party integrations | Unknown | Integration registry, credential scope and owner |

## Safe rotation sequence

1. Inventory privileged callers and sensor clients; record owners without copying secret values.
2. Confirm the supported way each consumer receives a replacement credential.
3. Provision a distinct `SENSOR_API_KEY` only after sensor owners can update and validate clients.
4. Verify sensor requests receive only the sensor role and tenant scope.
5. Create the new privileged key through an approved secure generation path and store it as a Cloudflare Worker secret.
6. Update every privileged caller and validate each one.
7. Confirm health checks, tenant isolation, sensor ingest, and payment regression tests.
8. Remove the plain-text binding and revoke the old key only after all consumers are confirmed.
9. Review available audit/authentication telemetry and retain sanitized evidence.

## Change restrictions

This inventory does not authorize fallback removal, payment-flow changes, Worker deployment, or uncoordinated credential revocation. The user has approved a coordinated rotation, but execution remains gated on the external consumer inventory and client update plan. No secret values belong in chat, GitHub, logs, tickets, or reports.


## Evidence addendum — refreshed deployed Worker inventory (2026-12-15)

A read-only Cloudflare account inventory returned exactly two deployed Worker scripts:

| Worker | Binding metadata | Secret-name inventory |
|---|---|---|
| `agente-os-15-5-hector-zapata` (primary) | `API_KEY`: `plain_text`; `AUDIT_SECRET`: `secret_text`; no `SENSOR_API_KEY` or `PAYMENT_API_KEY` | `AUDIT_SECRET` only |
| `aston-engineering-api-staging` | `DB` only | none |

Only binding names and types were retained. No secret values were requested or recorded. The staging Worker remains a separate credential inventory concern and is not evidence of a safe staging environment; its DB isolation issue is tracked separately under PROD-002.

### Updated disposition

- The primary Worker's privileged `API_KEY` is still a plain-text binding and must be treated as potentially exposed.
- No dedicated sensor key is configured in the inspected primary Worker. The source-level legacy fallback remains active when that binding is absent.
- No payment key is configured in the inspected primary Worker; payment authentication remains a distinct source-code path.
- The account inventory shows no additional deployed Worker scripts, but does not enumerate external devices, API clients, Shopify configuration, GitHub Actions secret values, operator machines, or third-party integrations.
- **No changes performed:** no secret generation, binding mutation, deployment, revocation, or fallback removal.


## Evidence addendum — repository consumer search (2026-12-15)

A repository-wide code/documentation search on the current audit branch found the following source-level references:

| Location | Finding | Classification |
|---|---|---|
| `src/auth.ts` | Validates `Authorization: Bearer` against `env.API_KEY` and grants the configured privileged API-key identity | Direct runtime consumer |
| `src/auth.ts` | Validates `X-Sensor-Key` against `SENSOR_API_KEY`; when absent, falls back to `API_KEY` | Direct runtime consumer / legacy compatibility |
| `src/mcp/governance.ts` | Calls central `authenticate()` and has a minimal-profile condition based on `env.API_KEY` | Indirect runtime dependency |
| `src/economy/x402.ts` | Uses `X-Payment-Key` with `PAYMENT_API_KEY`; explicitly does not treat privileged Bearer authentication as payment | Separate credential domain |
| `src/types.ts` | Declares the three environment credential fields and documents the sensor fallback | Type/config contract |
| `tests/auth-sensor-key.test.mts`, `tests/x402-payment-key.test.mts` | Contain synthetic fixture values and regression tests | Tests only; not deployed callers |

The search also found generic setup documentation and rotation/security runbooks. It did **not** identify a concrete deployed external client, sensor serial/agent identity, named integration owner, or production caller configuration in the repository. This is an absence of repository evidence, **not proof that external callers do not exist**.

### Current inventory conclusion

- Known source-level direct consumer classes: privileged Bearer API and sensor header API.
- Known indirect dependency: MCP governance configuration/authentication path.
- Payment is a separate entitlement path and must remain out of this rotation.
- External callers, sensors, gateways, CI secret consumers, Shopify app/theme settings, cron jobs, operator scripts, and third-party integrations remain unverified.
- No key usage telemetry or per-client last-success evidence was established by this repository search.
- **Decision:** PROD-001 remains OPEN/BLOCKED. Do not generate, install, rotate, revoke, or remove any production credential until external consumer ownership and migration paths are established.
