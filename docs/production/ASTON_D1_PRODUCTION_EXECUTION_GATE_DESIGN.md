# ASTON D1 — Production execution gate design

**Status:** implementation specification; not authorization to write to production.
**Branch:** feat/d1-production-execution-gate
**Production target:** Cloudflare account `70e8821e0eeeccb401d9ba0b3f4dbfe8`, D1 UUID `04ef0fcc-cf13-494c-8752-a300d6e6fe90` (`sos-db`).
**Protected staging:** D1 UUID `457d72d6-388b-4dad-bdd0-b32d3e905e00`.

## 1. Preserve the existing rehearsal path

Do not weaken or modify `scripts/apply-d1-production-migrations.mjs`. Its remote mode remains restricted to `aston-d1-rehearsal`. Production execution must be a separate entry point with an independent allowlist.

No Worker deployment, binding, secret, route, queue, Durable Object, R2, Vectorize, DNS, or traffic changes are in scope.

## 2. Production runner hard gates

The proposed runner must refuse to start unless every check below passes:

1. Require explicit flags `--remote --ack-production`; reject local mode.
2. Pin Cloudflare account ID and exact D1 UUID. Verify both from authoritative Wrangler/account metadata; never rely on database display name alone.
3. Reject every other D1 UUID, including staging and rehearsal IDs.
4. Require the operator to provide the expected source commit and three expected SHA-256 values. Hash the actual SQL files and compare byte-for-byte before any write.
5. Perform read-only preflight: inspect `sqlite_master`, all existing application tables and indexes, both Engineering table definitions, their two index definitions, and row counts. Stop on unexpected objects, drift, or pre-existing ledger state.
6. Verify the two existing Engineering tables and their indexes against the exact preserved contracts. Never rewrite or backfill their rows.
7. Apply only these three files, in order:
   - `0001_canonical_governance_schema.sql`
   - `0002_runtime_consumer_tables.sql`
   - `0003_indexes_and_constraints.sql`
8. After each file, verify every created table and index against its expected SQLite catalog definition before recording that version in `schema_migrations`.
9. Record the exact SHA-256 and application timestamp. Matching prior version/checksum is an idempotent verified skip; mismatched checksum is a hard stop.
10. Stop immediately on any unexpected command output, nonzero exit, missing object, contract mismatch, or ambiguous account/database identity. Never auto-repair with DROP/ALTER or improvised restore.
11. After all three migrations, assert exactly 3 ledger versions, 42 application tables (excluding Cloudflare's internal `_cf_KV`), and 41 indexes (39 migration indexes + 2 preserved Engineering indexes), with all definitions verified.
12. Run a second invocation and prove it skips all three migrations without creating duplicate objects or changing data.

## 3. Test requirements before PR approval

The new runner must have local automated tests proving it rejects:
- wrong account ID;
- wrong D1 UUID, staging UUID, and rehearsal UUID;
- missing `--ack-production`;
- local mode;
- source commit mismatch and each of the three checksum mismatches;
- existing `schema_migrations` with unexpected rows or checksum;
- pre-existing table/index collisions and table/index DDL drift;
- changed Engineering DDL, indexes, or row counts;
- a command failure between migrations;
- missing or malformed post-apply catalog results.

Positive tests must use a disposable SQLite/D1 fixture containing both original Engineering tables and their two indexes, then prove the exact 42-table/41-index target, all constraints, tenant-isolation contracts, the 3-row ledger, and a clean idempotent second run.

## 4. Evidence boundary and remaining rehearsal gap

Evidence already recorded in the project history:
- Production logical backup: 892 bytes; SHA-256 `E0909264BD277F641393F5D2515154112C501807AA691BBD967FF341B26A8188`.
- That backup was imported into a separate temporary D1; Cloudflare reported import `complete`; both Engineering table definitions and both indexes matched; both tables had zero rows.
- The full disposable rollback rehearsal exercised 40 application tables and 39 migration indexes, then verified recovery. It did **not** include the two preserved Engineering tables and their two indexes in the same 42/41 fixture.

Therefore a final exact-shape rehearsal remains mandatory: restore the verified 892-byte production backup into a fresh disposable D1, apply all three pinned migrations there using the candidate runner, assert 42 application tables and 41 indexes, test contracts and tenant isolation, execute the selected recovery procedure on a controlled fault, and verify the pre-fault baseline is recovered. Preserve existing temporary evidence databases; do not delete them as part of this task.

## 5. Review and execution boundary

- Implement the runner and its tests in this branch only.
- Open a draft PR; do not merge it.
- Require all relevant CI checks to pass and review the complete diff.
- Production execution requires a separate explicit approval naming this exact D1 UUID, migration versions 0001–0003, and execution window after the runner is reviewed and merged.
- This specification itself does not authorize production writes.
