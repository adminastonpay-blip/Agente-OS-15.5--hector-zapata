# RecoveryWorkflow — Local Runtime Validation Plan

Status: **IN PROGRESS — design/inspection complete; actual Workflow runtime test not yet implemented**

Scope: ASTON OS 15.5 Stage 0, PR #391. This plan explicitly excludes a deployed Staging Worker and all remote Cloudflare resources.

## 1. Verified repository findings

The current test `tests/recovery-journal-d1.integration.test.mts` starts Wrangler with `wrangler.recovery-journal-test.toml`. That config points to `tests/recovery-journal/worker.ts`, not to the production `src/index.ts` entrypoint.

The test Worker directly calls:
- `persistRecoveryJournalD1()`
- `readRecoveryJournalD1()`

It validates local D1 insert, idempotent retry, conflicting-payload rejection, tenant-scoped reads, and persistence across a local Worker process restart.

It does **not** instantiate or execute `RecoveryWorkflow`. It therefore does not validate Workflow step replay, the `waitForEvent()` approval boundary, Workflow instance lifecycle, or the actual `persist-journal` step running against D1. The existing test is valid adapter/local-D1 evidence, but not Workflow runtime E2E evidence.

The production Workflow is exported from `src/index.ts` and registered in `wrangler.toml` as `aston-recovery-workflow`. The production `Env` has a dedicated optional `RECOVERY_JOURNAL_DB` binding. The production D1 binding `DB` is separate and must not be reused for this test.

## 2. Selected alternative — Workers Vitest integration, local-only

Use Cloudflare's `@cloudflare/vitest-plugin` with its Workflow test APIs:
- `introspectWorkflowInstance()` to observe a known Workflow instance.
- `mockStepResult()` to isolate upstream mission-token verification, origin diagnosis, and model inference while allowing the real Workflow orchestration and journal step to execute.
- `mockEvent()` to satisfy the operator-approval wait.
- A dedicated test-only D1 binding backed by Miniflare local storage and a test-only database ID.
- Explicit disposal of Workflow introspectors/instances after each test to preserve per-test storage isolation.

Official references:
- https://developers.cloudflare.com/workers/testing/vitest-integration/
- https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/
- https://developers.cloudflare.com/workflows/build/test-workflows/
- https://developers.cloudflare.com/d1/best-practices/local-development/

The test configuration must point at the real Worker entrypoint (`src/index.ts`) so the real exported `RecoveryWorkflow` class is loaded. It must provide only a local test Workflow binding and a local test D1 binding for `RECOVERY_JOURNAL_DB`. It must not enable remote bindings or use the production `DB` binding.

## 3. Required test cases

1. Workflow completes with upstream steps mocked and operator approval supplied; the real `persist-journal` step writes exactly one row to local D1.
2. Replaying/retrying the journal step with the same Workflow instance and payload is idempotent.
3. A conflicting payload for the same Workflow instance fails closed and does not overwrite the original row.
4. A second tenant cannot read the first tenant's journal row.
5. The journal digest is verified on read; tampered payload/digest is rejected.
6. The Workflow's approval timeout path remains non-authorizing; no remediation or execution action is introduced.
7. Local Workflow instance disposal and test isolation prevent state leaking between test cases.

Where the Workflow test API cannot deterministically force a specific retry/replay condition, retain the adapter-level idempotency test as a separate test and report the limitation rather than claiming the Workflow retry was exercised.

## 4. Dependency and compatibility gate

The repository currently uses Node's built-in test runner for this integration and declares Wrangler as `^4.14.0`; it does not currently declare the Workers Vitest plugin or Vitest in the package manifest.

Before implementing the new runtime test, pin mutually compatible versions of:
- `@cloudflare/vitest-plugin` (Workflow introspection API requires at least 1.0.0; introspection for Workflows declared in `exports` requires at least 1.3.0).
- `vitest`
- Wrangler at a version compatible with the selected plugin and the repository's existing configuration.

Update `package.json` and `package-lock.json` together, then run `npm ci` and the new test in CI. Do not add an unpinned `npx`/runtime install workaround.

The current project declares the Workflow using a Wrangler `[[workflows]]` binding, so the initial test should use that existing binding pattern and `introspectWorkflowInstance(env.RECOVERY_WORKFLOW, instanceId)`. Do not migrate the production Workflow registration to `exports` as part of this test task.

## 5. Safety boundaries

- No Staging Worker, preview deployment, or remote Worker creation.
- No `wrangler deploy`, no remote `wrangler d1` command, and no Cloudflare API mutation.
- No connection to `sos-db`, no production D1 migration, and no production binding change.
- No R2 usage, billing changes, secrets, queue activation, or auto-remediation.
- Do not modify `main`, merge PR #391, or change its Draft status.
- Keep the existing local adapter test; it remains useful and complementary.

## 6. Acceptance criteria

The new CI job must show that the actual exported `RecoveryWorkflow` instance completed in local workerd/Miniflare and that the real journal step persisted to isolated local D1. CI output must identify the test as **local-only**. Passing adapter tests alone is insufficient.

Until these criteria pass, report:
- Local D1 adapter contract: PASS (existing evidence).
- Actual RecoveryWorkflow runtime + D1: NOT YET VERIFIED.
- Cloudflare deployed integration and production readiness: NOT VERIFIED / NO-GO.

## 7. Compatibility finding from the next implementation pass (2026-12-28)

The existing repository lockfile resolves Wrangler to the 4.14.x line and the project has no Vitest dependency. Installing the current Workers Vitest plugin without resolving the toolchain would be unsafe.

Cloudflare's current documentation confirms:
- The Workflow introspection APIs used here (introspectWorkflowInstance, mockStepResult, mockEvent) are available from @cloudflare/vitest-plugin 1.0.0 onward.
- The special 1.3.0 minimum applies to introspecting Workflows declared in Wrangler exports; ASTON currently uses the existing [[workflows]] binding, so that exports-only requirement does not apply.
- Current Workers Vitest integration runs locally in workerd/Miniflare and supports D1 and Workflows without remote connections when remote bindings are disabled.
- The current plugin line requires Vitest 4.1+ (peer range ^4.1.0 || ^5.0.0; Vitest 5 requires plugin 1.4.0+). Plugin 1.0.0's release line was built with Wrangler 4.124.0, so the repository's locked Wrangler 4.14.x must not be assumed compatible.

Sources checked:
- https://developers.cloudflare.com/workers/testing/vitest-integration/
- https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/
- https://developers.cloudflare.com/workers/testing/vitest-integration/configuration/
- https://github.com/cloudflare/workers-sdk/tree/main/packages/vitest-plugin

### Implementation decision

Do not edit package.json or package-lock.json until a single compatible, exact-pinned tuple of Wrangler + @cloudflare/vitest-plugin + Vitest has been resolved and the resulting lockfile can be generated and checked by npm ci. Do not use npx with floating versions and do not add a CI install step that bypasses the repository lockfile.

The runtime test design is now concrete:
1. Load src/index.ts as the Worker main entrypoint in the Workers Vitest plugin.
2. Disable remote bindings explicitly.
3. Supply RECOVERY_JOURNAL_DB as a test-only Miniflare D1 database and apply only migrations-production/0004_recovery_workflow_journal.sql to that local database.
4. Use the existing RECOVERY_WORKFLOW Workflow binding and introspectWorkflowInstance(env.RECOVERY_WORKFLOW, id).
5. Mock only verify-and-consume-mission-token, edge-diagnose, and reason-hypothesis; do not mock persist-journal. Inject the typed recovery.approved event, create the real Workflow instance, wait for completion, and query the local D1 row.
6. Assert that the journal row's tenant, mission, payload and digest match expectations, and that the workflow output is journaled: true.
7. Add separate negative cases for failed D1 persistence and approval timeout. The latter must result in not_approved; no test may call a remediation/execution endpoint.

This is a tooling compatibility gate, not a product architecture change. The implementation remains pending a reproducible lockfile and a green CI run.
