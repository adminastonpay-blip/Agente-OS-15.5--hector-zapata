# ASTON OS 15.5 — Etapa 0: evidencia y bloqueos (auditoría de rama)

- Fecha de auditoría: 2026-12-29
- Rama de trabajo: `chore/stage0-main-governance-and-pqc-e2e`
- Base: `main` en `1bd6caca7c78eb0fb1d71bfe99b168a31619893c`
- Restricción: sin cambios a `main`, sin despliegues, sin migraciones productivas, sin activación de consumidores y sin merge.

## Resultado ejecutivo

**Estado: Etapa 0 NO CERRADA.** Esta rama prepara gobernanza y consolida evidencia verificable, pero no convierte pruebas locales en integración desplegada. No se incrementa el porcentaje de preparación operativa por documentación o por workflows existentes.

## 1. Gobierno de main

Evidencia observada mediante GitHub API:
- `GET /repos/{owner}/{repo}/branches/main`: `protected=false`, `protection.enabled=false`, `required_status_checks.enforcement_level=off`, `contexts=[]`, `checks=[]`.
- `GET /repos/{owner}/{repo}/rulesets`: respuesta `[]`.
- `GET /repos/{owner}/{repo}/branches/main/protection`: HTTP 403 `Resource not accessible by integration`. La conexión no tiene permiso para leer la política detallada.
- `.github/CODEOWNERS` ya existe en main y asigna rutas sensibles a `@adminastonpay-blip`.
- `.github/workflows/cloudflare-ci.yml` ejecuta, entre otros, contratos de D1 local, aislamiento RAG, Control Gate, Recovery E2E, ML-DSA fail-closed, signer/KMS adapter, registro de claves, DecisionCertificate verifier/durable y provenance. Esos pasos forman parte del job `validate`; que existan no los hace checks requeridos en la configuración de GitHub.
- Se agrega `.github/PULL_REQUEST_TEMPLATE.md` con checklist explícito de evidencia, aprobación y Draft.

**Pendiente administrativo (bloqueante):** un administrador debe configurar y luego verificar en Branch Protection o Rulesets:
1. PR obligatorio hacia main y al menos una aprobación independiente (definir CODEOWNERS review y descartar auto-aprobación).
2. Dismiss stale approvals y restricciones a force-push/deletion.
3. Required checks exactos observados en la pestaña Checks de una PR de validación: como mínimo los jobs de Cloudflare CI que cubren Typecheck/Wrangler dry run, Miniflare smoke, SAFETY DO, AUPC receipt DO, sovereign key registry DO e issuer identity store. Agregar además los checks de Recovery Journal D1 e integración PQC E2E cuando esos workflows/tests existan.
4. Desactivar bypass administrativo no justificado y documentar excepciones.
5. Verificar que un merge de prueba sin aprobación/checks sea rechazado (sin hacer merge de prueba a main).

No se afirma que la política esté aplicada: la integración disponible no tiene permiso administrativo para configurarla.

## 2. Identidad y aislamiento de tenants

El workflow de CI contiene suites existentes de aislamiento (`test:rag-isolation`, `test:security`, `test:issuer-identity` y `test:issuer-gateway`), además de pruebas SQLite/DO para algunos componentes. Esas suites son evidencia de contratos concretos, no una prueba integral de que una sesión autenticada tenant-A no pueda leer, firmar, ejecutar o recuperar un Recovery Journal perteneciente a tenant-B.

No se encontró en el árbol de main el adaptador D1 Recovery Journal ni el test `recovery-journal-d1` que se habían trabajado en otra rama. El `src/workflows/recovery.ts` de main consume `MISSION_TOKEN_PUBLIC_KEY`, valida la misión y el tenant del token, pero persiste el resultado bajo `this.env.JOURNAL.put(...)` y falla si falta ese binding. Por tanto, no hay prueba ejecutable desde esta base que demuestre lectura/recuperación tenant-scoped del Recovery Journal D1.

**Estado:** aislamiento parcial probado por suites existentes; la matriz de autorización integral tenant-A contra tenant-B sigue pendiente. No se ejecutó contra un Worker desplegado/staging en esta tarea.

## 3. ML-DSA-65 extremo a extremo

`src/crypto/pq.ts` implementa generación y firma ML-DSA-65 con error fail-closed en esas funciones. Sin embargo, eso no demuestra el flujo completo de emisión de clave, firma de DecisionCertificate, transporte y verificación independiente.

La documentación de arquitectura en main especifica que DC-1 usa Ed25519 y reserva ML-DSA-65 para un perfil separado DC-PQ. El verificador independiente de DecisionCertificate y el contrato durable DC-1 son Ed25519; el perfil DC-PQ aún requiere esquema, signer, verifier, integración con registry y vectores de prueba propios. El adaptador AWS KMS y contratos de registro existentes no prueban custodia/operación real de una clave ML-DSA en KMS/HSM ni validación independiente de una firma DC-PQ transportada.

**Estado:** ML-DSA-65 disponible en una ruta de helper y contratos/pruebas existentes; E2E independiente DC-PQ no demostrado. Dependencias clásicas explícitas: DC-1/DecisionCertificate sigue siendo Ed25519; AUPC histórico DC-1 también conserva su perfil clásico. No se debe etiquetar DC-1 como PQC.

## 4. Recovery Workflow <-> D1

El código de `main` muestra `RecoveryWorkflow` escribiendo a `JOURNAL` (R2) y no a D1. No se encontró `src/core/recovery-journal.ts`, `tests/recovery-journal-d1.test.mts` ni workflow `recovery-journal-d1-validation.yml` en esta base. En consecuencia no se puede afirmar que el Workflow desplegado escriba, persista y recupere entradas en D1, ni que supere reinicio/fallo con idempotencia.

El rehearsal D1 y el adaptador D1 documentados en una rama de trabajo separada no son evidencia incorporada a este commit base, y no sustituyen un test del Workflow runtime enlazado a un D1 aislado. No se desplegó Worker ni se modificó ningún binding.

**Estado:** bloqueado; requiere integrar de forma revisada el adaptador y ejecutar prueba aislada real del Workflow con D1, incluyendo reinicio, reintento, duplicado, conflicto de contenido, tenant cruzado y read-after-write.

## Matriz de cierre

| Control | Estado | Evidencia / condición de cierre |
|---|---|---|
| Branch protection / required checks | BLOCKED | API reporta protección deshabilitada y rulesets vacíos; falta acción admin y verificación |
| CODEOWNERS | PRESENT | Archivo ya existente en main |
| PR validation template | PREPARED | Checklist agregado en esta rama |
| Tenant isolation integral Recovery | PARTIAL / OPEN | Suites existentes, falta prueba autenticada tenant-A contra todas las operaciones sobre tenant-B |
| ML-DSA-65 helper / fail-closed | PARTIAL | No equivale a DC-PQ E2E |
| DC-PQ independent verifier | OPEN | DC-1 verificador Ed25519; DC-PQ aún no implementado como perfil completo |
| Recovery Workflow -> D1 | BLOCKED | main usa R2 JOURNAL; no existe adaptador D1 en esta base |
| Staging deployed evidence | NOT RUN | No se desplegó ni se alteró configuración |

## Comandos de validación disponibles (no ejecutados por esta integración)

- `npm run test:rag-isolation`
- `npm run test:security`
- `npm run test:issuer-identity`
- `npm run test:issuer-gateway`
- `npm run test:crypto-pq-fail-closed`
- `npm run test:ml-dsa65-signer-contract`
- `npm run test:aws-kms-ml-dsa65-adapter`
- `npm run test:ml-dsa65-public-key-contract`
- `npm run test:ml-dsa65-key-registry`
- `npm run test:decision-certificate-verifier`
- `npm run test:decision-certificate-durable`
- `npm run test:recovery-e2e`
- `npm run test:proof`

No se informa PASS/FAIL de esos comandos porque no se ejecutaron en un runner de CI ni en un checkout local de esta rama. Los checks deben dispararse en GitHub Actions y revisarse por job antes de considerarlos evidencia.
