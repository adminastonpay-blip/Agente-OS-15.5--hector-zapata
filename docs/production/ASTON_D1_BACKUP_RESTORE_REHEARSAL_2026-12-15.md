# ASTON OS 15.5 — D1 backup/restore rehearsal evidence

**Date:** 2026-12-15  
**Scope:** disposable Cloudflare D1 databases only  
**Disposition:** logical export/import rehearsal PASS; production recovery/rollback gate remains OPEN

## 1. Safety boundary

This rehearsal used two newly created disposable D1 databases and one synthetic fixture. It did not access or modify production `db1` or protected staging `aston-rag-staging-db`. No Worker binding, deployment, route, secret, queue, or production data was changed.

## 2. Disposable resources

| Role | Database | UUID |
|---|---|---|
| Export source | `aston-d1-rehearsal` | `53c2aa1a-e451-4e88-bca8-106be8c63670` |
| Restore target | `aston-d1-restore-rehearsal` | `5504f8cc-01e2-495a-ab46-0ee91a2f0dda` |

Both were confirmed empty before the fixture was created.

## 3. Synthetic fixture

The source received only this fixture:

```sql
CREATE TABLE rehearsal_probe (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL
);
INSERT INTO rehearsal_probe (id,payload)
VALUES ('fixture-001','synthetic-backup-restore-check');
CREATE INDEX idx_rehearsal_probe_payload
ON rehearsal_probe(payload);
```

Source inspection confirmed the table, its two columns, primary-key autoindex, named index, and the exact fixture row.

## 4. Export artifact and integrity

Cloudflare D1 export completed successfully and returned a temporary signed download URL. The URL is intentionally not recorded here.

The downloaded SQL was inspected and contained the expected table DDL, one fixture INSERT, and the named index DDL.

The exact upload artifact used for the successful import was the 281-byte file `aston-d1-rehearsal-export-v2.sql`:

- SHA-256: `9572CB222AC33E1CE3D22B383B4E3FBC983655990C1609EBD66670476DD6CECF`
- MD5: `D11B2C7325C49BBB8B9669FA8F057FFE`

The additional final LF in this copy is included in the recorded hashes.

## 5. Transfer and restore result

Cloudflare import initialization accepted the MD5 and returned a fresh upload URL and import filename. The binary PUT returned HTTP 200. The response ETag matched the expected MD5 exactly:

- Expected MD5: `d11b2c7325c49bbb8b9669fa8f057ffe`
- Received ETag: `d11b2c7325c49bbb8b9669fa8f057ffe`
- Match: `true`

Only after that match, the import ingest operation was submitted. Cloudflare returned:

- `success: true`
- `status: complete`
- `num_queries: 4`
- `num_tables: 1`
- `changed_db: true`

The final bookmark was `00000005-00000006-00005142-d44b0afc77a786424a4560fc46a4550a`.

## 6. Independent source/target comparison

Read-only queries against both disposable databases returned identical results:

- Table `rehearsal_probe` exists.
- Columns: `id TEXT PRIMARY KEY`; `payload TEXT NOT NULL`.
- Index: `idx_rehearsal_probe_payload ON rehearsal_probe(payload)`.
- Fixture row: `fixture-001` / `synthetic-backup-restore-check`.

**Conclusion:** logical export, checksum-verified upload, import, and post-restore comparison passed for this synthetic one-table fixture.

## 7. Cleanup and post-cleanup inventory

Cloudflare confirmed successful deletion of both disposable UUIDs listed above. A subsequent D1 inventory returned exactly the four pre-existing databases:

- `aston-rag-staging-db` — `457d72d6-388b-4dad-bdd0-b32d3e905e00`
- `aston_vbc_registry` — `84a207d3-a9bc-4408-9ab8-7ecb6daf4212`
- `d1-aston` — `b1d82632-689a-4a5c-9493-ce85144300d1`
- `db1` — `04ef0fcc-cf13-494c-8752-a300d6e6fe90`

The two rehearsal databases are no longer present.

## 8. What this evidence does NOT prove

This is not a full production backup test. It does not establish:

- completeness or integrity of a backup of the current production database;
- successful restoration of the full 42-table application schema and production rows;
- a safe in-place rollback of a partially applied production migration;
- availability, retention, or operational behavior of D1 Time Travel for the production database;
- a production execution window, operator/observer readiness, or authorization.

The existing local Wrangler migration rollback test demonstrates rollback behavior for a deliberately failed local migration fixture. It is not evidence of a Cloudflare-hosted production rollback or a Time Travel recovery rehearsal.

## 9. Remaining mandatory gate

**Production D1 migration remains NOT AUTHORIZED and NOT RUN.**

Before any production write, a separate disposable rehearsal must demonstrate the selected rollback/recovery mechanism against a populated disposable D1: capture a recovery point, apply a controlled change, execute the recovery procedure, and compare schema and data to the pre-change baseline. The exact recovery semantics and any data-loss window must be documented. If this cannot be demonstrated, stop and do not run production migrations.

No production or staging database may be used for that rehearsal.
