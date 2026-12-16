# API_KEY rotation — overlap implementation

**Status:** code preparation only; not deployed.  
**Branch:** `security/api-key-rotation-overlap`  
**Production Worker:** `agente-os-15-5-hector-zapata`

## What this change does

- Adds optional `API_KEY_NEXT` to the Worker environment contract.
- Allows `Authorization: Bearer` to authenticate with either the existing `API_KEY` or the overlap credential.
- Keeps the existing privileged identity unchanged: tenant `default`, roles `admin` and `executor`.
- Keeps legacy sensor fallback bound exclusively to `API_KEY`; `API_KEY_NEXT` is never accepted in `X-Sensor-Key`.
- Leaves `SENSOR_API_KEY` and `PAYMENT_API_KEY` semantics unchanged.
- Adds regression tests for the overlap Bearer path and sensor isolation.

## What this change does not do

- Does not create or set a Cloudflare secret.
- Does not change the live `API_KEY` binding.
- Does not configure `SENSOR_API_KEY`.
- Does not deploy the Worker.
- Does not revoke or invalidate any credential.
- Does not claim that external callers have been inventoried.

## Safe execution sequence

1. Merge this code only after focused tests and CI pass.
2. In a separately approved production change, provision a high-entropy `API_KEY_NEXT` as a Cloudflare Worker secret. Never use a plain-text `[vars]` binding.
3. Verify a controlled administrative caller with the new Bearer key and confirm the existing Bearer key still works.
4. Inventory/update every privileged external caller. Use sanitized request telemetry or client-side ownership records; never log request headers, credential values, or raw hashes.
5. Identify and migrate sensor clients to a distinct `SENSOR_API_KEY`; verify sensor-only role and tenant.
6. Only after all callers and sensors are confirmed migrated, replace the old `API_KEY` with the new secret and remove the temporary overlap binding in a separately reviewed change.
7. Verify old-key rejection, new-key success, sensor ingest, payment regression tests, and authenticated health checks.
8. Record sanitized evidence and close the rotation.

## Important limitation

The repository does not enumerate deployed external callers. The current Worker metadata showed `API_KEY` as `plain_text` and no dedicated `SENSOR_API_KEY`. The overlap code creates a safe migration mechanism, but it cannot by itself identify which external systems are still using the old credential. Do not revoke the old credential until that evidence exists.

## Rollback

If the new credential fails validation, stop the rollout and leave the old credential in place. Do not remove the old binding, do not deploy a partial revocation, and do not change payment credentials. Any rollback after the new key is suspected compromised must use a newly generated replacement, not a known-exposed value.
