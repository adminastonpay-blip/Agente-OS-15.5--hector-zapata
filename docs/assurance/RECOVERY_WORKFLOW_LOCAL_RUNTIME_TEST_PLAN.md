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


## 8. Revalidación de toolchain y aislamiento — 2026-12-29

Esta sección corrige el dato de versión de la sección 7, que estaba desactualizado.

### Hechos observados en la rama

- `package.json` declara Wrangler con rango `^4.14.0`, pero el `package-lock.json` de esta rama resuelve realmente `wrangler@4.171.0` (lockfileVersion 3).
- `package.json` todavía no declara `vitest` ni `@cloudflare/vitest-plugin`.
- `wrangler.toml` define el Worker principal `src/index.ts`, un D1 productivo `DB=sos-db`, y `RECOVERY_WORKFLOW` mediante `[[workflows]]` con nombre `aston-recovery-workflow` y clase `RecoveryWorkflow`.
- En `src/workflows/recovery.ts`, los nombres exactos de los pasos son `verify-and-consume-mission-token`, `edge-diagnose`, `reason-hypothesis`, `await-operator-approval` (evento `recovery.approved`) y `persist-journal`.
- El paso `persist-journal` guarda el `event.instanceId`, `missionClaims.tenantId`, `m.id` y un payload que excluye `mission_token`. Por eso los mocks deben devolver claims compatibles con el verificador y el test debe validar la fila real generada por el Workflow, no una fila construida por el test.

### Corrección de seguridad de configuración

No cargar `wrangler.toml` en la configuración Vitest de esta prueba: ese archivo incluye el binding productivo `DB=sos-db` y otros bindings/overrides que no son necesarios. La configuración de prueba debe declarar explícitamente `main: "./src/index.ts"`, compatibilidad necesaria, un D1 Miniflare local exclusivo llamado `RECOVERY_JOURNAL_DB` y el Workflow binding local de prueba `RECOVERY_WORKFLOW` con `name: "aston-recovery-workflow"` y `className: "RecoveryWorkflow"`. Mantener `remoteBindings: false`; no declarar ni heredar `DB`, secrets, R2, queue consumers ni endpoints remotos. Aplicar exclusivamente la migración 0004 a ese D1 efímero/local.

Esto permite probar el entrypoint y la clase reales sin cargar las configuraciones de datos productivos ni depender de un Staging Worker. La documentación de Cloudflare indica que Workflows y D1 son simulados localmente en Miniflare, y que la introspección requiere un Workflow binding disponible en `env`.

### Compatibilidad: estado y decisión

- La documentación vigente indica que `@cloudflare/vitest-plugin` admite Vitest `^4.1.0 || ^5.0.0`; Vitest 5 requiere plugin >=1.4.0.
- La versión publicada más reciente observada para el plugin es `1.13.2`.
- Desde la línea 1.9.0, el plugin dejó de depender de Wrangler como dependencia propia; ASTON sigue necesitando su Wrangler CLI separado para los demás scripts.
- El lock de ASTON ya contiene Wrangler 4.171.0; no corresponde describirlo como 4.14.x. La versión exacta de Wrangler no prueba por sí sola la compatibilidad de la configuración Vitest.
- **No se instaló ni se ejecutó** el nuevo toolchain, y no se generó lockfile para Vitest. Por tanto, `@cloudflare/vitest-plugin@1.13.2` + una versión compatible de Vitest es una combinación candidata basada en el peer range documentado, no una combinación validada en ASTON.

No cambiar aún `package.json` ni `package-lock.json`. El siguiente paso de implementación requiere generar el lockfile con npm, ejecutar `npm ci`, ejecutar el test real en CI y revisar sus logs. No sustituir ese proceso con `npx` flotante ni instalación temporal sin lock.

### Alcance de evidencia

La prueba de runtime debe:
1. Introspectar el binding local `RECOVERY_WORKFLOW` con `introspectWorkflowInstance`.
2. Mockear solo los tres pasos externos previos (`verify-and-consume-mission-token`, `edge-diagnose`, `reason-hypothesis`), con resultados tipados y coherentes.
3. Inyectar el evento `recovery.approved` con `approved: true` y un operador de prueba.
4. Ejecutar el Workflow real y dejar que `persist-journal` escriba en D1 local.
5. Comprobar estado completado, salida `journaled: true`, una sola fila, tenant/mission/instance ID y digest/payload.
6. Probar por separado timeout de aprobación y error D1; timeout debe acabar en `not_approved`, y fallo D1 debe dejar el Workflow fallido sin fallback silencioso.
7. Disponer el introspector al terminar cada test.

La idempotencia/conflicto del adaptador ya tiene evidencia separada en el test local existente; no afirmar que se ejercitó replay real del Workflow salvo que el nuevo test fuerce y observe ese replay.

Fuentes oficiales consultadas el 2026-12-29:
- https://developers.cloudflare.com/workers/testing/vitest-integration/
- https://developers.cloudflare.com/workers/testing/vitest-integration/configuration/
- https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/
- https://developers.cloudflare.com/workflows/build/test-workflows/
- https://www.npmjs.com/package/@cloudflare/vitest-plugin


## 9. Configuración Vitest sin cargar Wrangler — corrección basada en documentación oficial (2026-12-29)

La documentación oficial actual de Workers Vitest confirma que `cloudflareTest()` admite directamente `main: "./src/index.ts"` junto con `miniflare`, sin especificar `wrangler` ni `config`. Esto es preferible a cualquier configuración derivada de `wrangler.toml` para evitar heredar el binding productivo `DB=sos-db`, secretos locales u otros bindings no requeridos.

Configuración prevista (esqueleto; aún no incorporado ni ejecutado):

```ts
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      main: "./src/index.ts",
      remoteBindings: false,
      miniflare: {
        compatibilityDate: "2026-12-28",
        compatibilityFlags: ["nodejs_compat"],
        d1Databases: {
          RECOVERY_JOURNAL_DB: "aston-recovery-workflow-vitest-local",
        },
        workflows: {
          RECOVERY_WORKFLOW: {
            name: "aston-recovery-workflow",
            className: "RecoveryWorkflow",
          },
        },
      },
    }),
  ],
  test: {
    include: ["tests/recovery-workflow-vitest/**/*.test.ts"],
  },
});
```

No declarar `DB`, `JOURNAL`, `AI`, secrets, Queue, Analytics Engine, Vectorize, Durable Object namespaces ni endpoints externos en este Miniflare config. No pasar `wrangler.configPath`. La documentación especifica que omitir tanto `config` como `wrangler` evita cargar archivos de configuración y secretos locales; `main` define el Worker real a probar. `miniflare` acepta opciones sin `script`/ `scriptPath` y `main` es la opción explícita para el entrypoint.

Para la tabla de journal, crear un fixture de migración local exclusivo bajo `tests/recovery-workflow-vitest/migrations/` que contenga solo el SQL de `migrations-production/0004_recovery_workflow_journal.sql`; aplicar ese fixture a `env.RECOVERY_JOURNAL_DB` con `readD1Migrations()` + `applyD1Migrations()`, o ejecutar el mismo SQL aislado en el setup. No leer ni aplicar el directorio completo `migrations-production`.

### Toolchain propuesto (no validado aún en ASTON)

- Wrangler CLI: mantener el lock ya existente en `4.171.0`; no cambiar su resolución durante este paso.
- `@cloudflare/vitest-plugin`: pin candidato `1.13.2`.
- `vitest`: pin candidato `4.1.0`, dentro del peer range publicado por el plugin (`^4.1.0 || ^5.0.0`).
- Node CI: workflow actual configura Node 22; Wrangler 4.171.0 requiere Node >=22.12.0, por lo que el setup debe seguir resolviendo una versión 22.x que cumpla ese mínimo.

El manifiesto npm publicado del plugin 1.13.2 confirma el peer range de Vitest. Aun así, este tuple permanece **candidato** hasta que npm genere el lockfile, `npm ci` lo reproduzca y CI ejecute el test. No se modificaron package manifests ni lockfile en este commit.

Fuentes oficiales:
- https://developers.cloudflare.com/workers/testing/vitest-integration/configuration/ (opciones `main`, `miniflare`, omisión de config/Wrangler y carga de secretos).
- https://developers.cloudflare.com/workers/testing/vitest-integration/test-apis/ (Workflow introspection y D1 migrations).
- https://github.com/cloudflare/workers-sdk/blob/%40cloudflare/vitest-plugin%401.13.2/packages/vitest-plugin/package.json (peer dependency Vitest).
- https://developers.cloudflare.com/workers/testing/vitest-integration/write-your-first-test/ (compatibilidad de versiones).
