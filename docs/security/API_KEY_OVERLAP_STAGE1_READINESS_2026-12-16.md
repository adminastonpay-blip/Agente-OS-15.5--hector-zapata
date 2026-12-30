# API_KEY overlap transition — Stage 1 readiness

**Date:** 2026-12-16  
**Environment:** production Worker `agente-os-15-5-hector-zapata`  
**Change class:** repository-only readiness evidence; no production mutation.

## Verified source state

Inspection of `src/auth.ts`, `src/types.ts`, and `tests/auth-sensor-key.test.mts` on the default branch found that the overlap mechanism is already implemented:

- `API_KEY_NEXT` is included in privileged Bearer authentication.
- `API_KEY` remains accepted during the overlap window.
- `API_KEY_NEXT` is not accepted as an `X-Sensor-Key`.
- The legacy sensor fallback remains tied to `API_KEY` only.
- A dedicated `SENSOR_API_KEY` remains separate and must not equal `API_KEY`.
- Payment authentication remains on its separate `PAYMENT_API_KEY` path.

The focused sensor-auth tests already contain regression cases for the overlap credential, rejection of the overlap credential on the sensor header, and legacy sensor compatibility.

## What this stage does — and does not do

This branch records the existing implementation and the safe operational boundary. It does not generate, set, rotate, reveal, or revoke any credential. It does not change Worker settings, deploy code, change D1, or alter external clients.

## Required order before production rotation

1. Identify privileged Bearer callers and their secret-update mechanisms.
2. Identify sensor clients that may still rely on the legacy `X-Sensor-Key` fallback.
3. Confirm a distinct sensor secret and test sensor-only behavior in a controlled environment.
4. Provision `API_KEY_NEXT` only as a Cloudflare Worker secret, after the consumer update plan is ready.
5. Update and validate every privileged caller while both keys are accepted.
6. Only after evidence confirms migration, remove the old plain-text `API_KEY` binding and retire the old credential.
7. Verify new-key success, old-key rejection, sensor ingest, and payment regression.

## Current disposition

- Repository overlap code: present.
- Focused overlap regression tests: present in `tests/auth-sensor-key.test.mts`.
- External consumer inventory: incomplete / unknown.
- Production `API_KEY`: remains unchanged; previously observed as `plain_text`.
- Production `API_KEY_NEXT` secret: not provisioned.
- Deployment: none.
- Rotation / revocation: none.

**Gate:** do not provision or revoke credentials until the consumer-update plan is established. User authorization for coordinated rotation does not waive the safety gate for unknown external consumers.
