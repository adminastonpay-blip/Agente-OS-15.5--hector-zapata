# ASTON RecoveryWorkflow — isolated D1 staging runbook

## Scope and safety boundary

This runbook validates the dedicated `RECOVERY_JOURNAL_DB` binding against a
separate Cloudflare D1 database. It does **not** create a staging Worker, deploy
a Worker, modify `main`, touch production D1 (`sos-db`), use R2, or execute
mission remediation. The production `wrangler.toml` is not loaded.

The migration is additive:
`migrations-production/0004_recovery_workflow_journal.sql`.

**No remote command or migration is authorized by this PR.** The manual
workflow is disabled by default and the smoke script requires an explicit
environment guard. The migration must be reviewed and separately authorized
before anyone applies it.

## Files and bindings

- `wrangler.recovery-staging.toml`: isolated Worker metadata and one D1
  binding, `RECOVERY_JOURNAL_DB`; the database ID is a placeholder.
- `vitest.recovery-workflow-staging.config.mts`: Workers Vitest integration
  configured to use the isolated Wrangler config and remote D1 binding.
- `tests/recovery-workflow-staging/recovery-workflow-staging.test.ts`: writes,
  idempotency collision, fresh read/recovery, SHA-256 verification, tamper
  rejection, and tenant-A/tenant-B isolation.
- `scripts/recovery-workflow-staging-smoke.mjs`: read-only schema preflight
  followed by the staging integration suite. It never applies migrations.

The remote binding is deliberately explicit in the staging-only config. Do not
use that config for a general `wrangler dev` session or deployment.

## Provisioning checklist — requires separate approval

1. Create or identify a dedicated D1 database named
   `aston-recovery-journal-staging`. It must not be `sos-db`, a production
   database, or a shared preview database.
2. Record its D1 database ID and replace
   `<STAGING_D1_DATABASE_ID>` in the staging config only after authorization.
3. Verify account ID, database name, and database ID in Cloudflare Dashboard.
4. Provision a scoped Cloudflare API token with only the permissions required
   for D1 inspection and writes, scoped to the intended account:
   - Account / D1 / Read
   - Account / D1 / Edit
   Do not grant Workers Scripts Edit/Deploy, R2, Queues, DNS, or production
   secrets for this test.
5. Supply credentials at execution time through environment variables or
   GitHub Actions secrets. Never commit them:
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   - `STAGING_D1_DATABASE_ID`
6. Do not proceed until the user explicitly approves the target database and
   migration operation.

## Migration procedure — documented only, not executed

After approval, an operator should first inspect the remote migration state
using the dedicated config and confirm that the only intended pending migration
is `0004_recovery_workflow_journal.sql`. Review the exact target database ID
and migration SQL before applying anything.

The apply command is intentionally not embedded in the smoke script or the
manual workflow. A separately authorized operator may apply the migration
using Wrangler's D1 migration command with `--remote` and this dedicated config.
Capture the command output and post-migration table/index inventory as evidence.
Never use `wrangler.toml` or the production database name for this procedure.

## Manual smoke execution — only after approval

Set the three credential/target environment variables above and set
`ALLOW_REMOTE_STAGING_SMOKE=1` only after the user approves the isolated
staging smoke test. Then run:

```sh
node scripts/recovery-workflow-staging-smoke.mjs
```

The script:
1. Checks the explicit authorization guard and confirms the configured D1 ID.
2. Runs a read-only `sqlite_master` preflight against the dedicated staging D1.
3. Runs the Vitest integration suite against `RECOVERY_JOURNAL_DB`.

The test writes uniquely named smoke records. It verifies a repeated identical
write returns the original row; a conflicting payload fails closed; a fresh
read retrieves the durable row; SHA-256 matches the stored canonical payload;
tampering is detected; and tenant B cannot read tenant A's record.

## GitHub Actions

`.github/workflows/recovery-workflow-staging-validation.yml` is
`workflow_dispatch` only. It requires the boolean confirmation input and
repository variable `STAGING_D1_DATABASE_ID`, plus secret
`STAGING_CLOUDFLARE_API_TOKEN` and variable `STAGING_CLOUDFLARE_ACCOUNT_ID`.
It does not run on pull requests or pushes. It never runs migrations or deploys.

## Evidence and exit criteria

Retain the workflow run URL, D1 database name/ID (redact account credentials),
migration inspection output, schema inventory, test output, and the exact commit.
A passing local Vitest run is not evidence of remote staging. A passing remote
staging smoke test is not evidence of production readiness or deployment.
