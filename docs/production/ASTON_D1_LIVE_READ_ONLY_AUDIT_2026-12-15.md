# ASTON OS 15.5 — Live D1 read-only audit: migration ledger

**Audit date:** 2026-12-15  
**Target:** Cloudflare account `70e8821e0eeeccb401d9ba0b3f4dbfe8`, D1 `db1` / `04ef0fcc-cf13-494c-8752-a300d6e6fe90`  
**Mode:** read-only; no production writes, migrations, binding changes, or Worker deployment.

## Verified evidence

- The production D1 catalog returned **42 application tables**, including `schema_migrations`.
- The migration ledger returned exactly three ordered versions: `0001`, `0002`, and `0003`.
- The exact UTF-8 contents of the three SQL migration files on `main` were independently hashed with SHA-256. All three computed values match both the existing rehearsal reconciliation record and the live production ledger:

| Version | SHA-256 of current SQL | Live ledger |
|---|---|---|
| 0001 | `50b2c0d33b4b9daeea137224352e02b4c94bd1f88b790b0404d4f01bb069dcb7` | MATCH |
| 0002 | `a0734d9e863879ca76ed21d95d2172b10d7d723701f480c17a7fa050ab34e2e6` | MATCH |
| 0003 | `58b885ef59d9f77f7775be4df0f32da78653da63c11f82fb9c07bdb4d04c41c3` | MATCH |

## Exact production DDL comparison

The live `sqlite_master` catalog was compared against the current versioned migration SQL and the two preserved Engineering table/index definitions:

- **Tables:** 42 expected / 42 observed; no missing or unexpected names; **0 DDL mismatches**.
- **Indexes:** 41 expected / 41 observed; no missing or unexpected names; **0 DDL mismatches**.
- The 40 migration-created tables (including `schema_migrations`) and 39 migration-created indexes match their source SQL after formatting-only normalization.
- The two pre-existing Engineering tables and their two indexes also match their preserved definitions.
- The read-only DDL query reported `rowsWritten: 0`.

## Defect found and correction

The prior production execution gate populated its `sha256` fields with 40-character Git blob SHA-1 identifiers. Those values were not SHA-256 checksums and could not match the 64-character checksums recorded by the migration runner.

The isolated code correction replaces those pins with the verified 64-character SHA-256 values and adds validation that rejects malformed or 40-character values. Tests assert the exact pins and reject the former SHA-1 value.

## Scope and remaining work

This audit establishes ledger/checksum consistency and exact DDL parity for the observed production table/index catalog. It does **not** establish complete backup/restore assurance, application-level integrity, tenant isolation in production, or production runtime health.

No migration was re-run. No production data was changed. The D1 tool reported `rowsWritten: 0` for the ledger and catalog reads.

**Disposition:** ledger/checksum verification PASS; Stage 3 remains OPEN pending exact schema/constraint/index verification, preservation checks for the pre-existing Engineering tables, and backup/restore evidence.
