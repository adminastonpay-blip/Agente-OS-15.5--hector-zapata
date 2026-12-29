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


---

## Actualización de evidencia — ruleset, DC-PQ y Recovery Journal D1

Fecha: 2026-12-29. Esta actualización pertenece a `chore/stage0-main-governance-and-pqc-e2e`; no despliega recursos ni modifica bindings productivos.

### 1. Gobierno de main — ruleset verificado

Consulta de solo lectura a GitHub:
- Ruleset ID: `30753197`, nombre `Protect-stage0-gate`.
- `enforcement=active`; condición: `refs/heads/main`.
- Reglas activas: `deletion`, `non_fast_forward`, `pull_request` y `required_status_checks`.
- PR: resolución obligatoria de conversaciones, CODEOWNERS review, stale reviews descartadas y rama actualizada contra base.
- Checks requeridos registrados exactamente: `cloudflare CI`, `Execute RAG isolation red-team tests`, `Deterministic anomaly evaluator tests`, `Dependency audit, SPDX SBOM, and Worker bundle`.
- `strict_required_status_checks_policy=true`; `bypass_actors=[]`; `current_user_can_bypass=never`.

**Brecha de gobernanza restante:** el ruleset declara `required_approving_review_count=0` y `require_last_push_approval=false`. CODEOWNERS review está activado, pero no equivale a exigir una aprobación independiente. Por ello 0A pasa de BLOCKED a PARTIAL; para cerrarlo completamente, el administrador debe exigir al menos una aprobación no autorreferente (si ésa es la política deseada) y mantener la revisión del último push según el modelo de amenaza.

Nota: la rama `main` ahora está en `3ccae5437d3434209c2cfd222d5daa7b7d8e20d8`. La PR #390 aparece fusionada por la cuenta administradora; no fue fusionada por esta ejecución. Los nuevos cambios continúan en esta rama y deben revisarse en una PR Draft separada.

### 2. DC-PQ — implementación y alcance

Archivos:
- `src/provenance/decision-certificate-verifier.ts`: conserva DC-1/Ed25519 y agrega DC-PQ/ML-DSA-65. La pareja perfil/algoritmo debe coincidir; DC-PQ + Ed25519 se rechaza como `profile_algorithm_mismatch`. DC-PQ exige versión 2.0, firma ML-DSA-65 de 3309 bytes y clave pública DER-SPKI ML-DSA-65. Se conserva la verificación de tenant, timestamp independiente y vigencia/revocación de clave.
- `src/provenance/decision-certificate-dc-pq.ts`: emisión aislada con generación ML-DSA-65 mediante `src/crypto/pq.ts`, firma con separación de dominio `ASTON:DecisionCertificate:DC-PQ\u0000` y exportación pública SPKI.
- `tests/quantum-lab/dc-pq-e2e.ts`, `tests/quantum-lab/worker.ts`, `tests/quantum-lab/integration.test.mts`: emisión, firma, serialización JSON, verificación independiente y vectores negativos (payload alterado, firma alterada, clave expirada y downgrade a Ed25519).
- El workflow Cloudflare CI ejecuta `npm run test:quantum-lab`, ahora incluyendo DC-PQ E2E.

**Límite crítico:** la emisión E2E usa claves ML-DSA-65 efímeras en workerd local; no es un signer de producción. No está conectada a KMS/HSM, al registro soberano de claves productivo ni a una fuente externa real de timestamp. DC-1/Ed25519 sigue disponible por compatibilidad y no se etiqueta como poscuántico.

### 3. RecoveryWorkflow — D1 y aislamiento

Archivos:
- `src/core/recovery-journal-d1.ts`: persistencia D1 insert-once por Workflow instance ID, digest SHA-256 de JSON canónico, conflicto ante tenant o contenido divergente, y lectura siempre filtrada por tenant.
- `src/workflows/recovery.ts`: usa `RECOVERY_JOURNAL_DB` cuando el binding dedicado está presente; R2 `JOURNAL` permanece como fallback de compatibilidad únicamente cuando D1 no está enlazado. Un error de D1 no cae silenciosamente a R2: falla cerrado.
- `src/types.ts`: binding opcional `RECOVERY_JOURNAL_DB`.
- `migrations-production/0004_recovery_workflow_journal.sql`: migración aditiva, no aplicada a producción ni incorporada al runner productivo.
- `wrangler.recovery-journal-test.toml`, `tests/recovery-journal/**`, `tests/recovery-journal-d1.integration.test.mts`: harness de Worker local con D1 local persistido entre reinicios. El test cubre escritura, retry idéntico, conflicto de contenido, reinicio del proceso, recuperación, lectura tenant-scoped y ausencia de rutas de sign/execute/recover en el harness.
- Cloudflare CI incorpora `npm run test:recovery-journal-d1-integration`.

**Límite crítico:** este harness ejercita el mismo adaptador D1 que invoca RecoveryWorkflow, pero no inicia un Workflow runtime real de Cloudflare ni demuestra todavía una ejecución desplegada con D1. Los endpoints de sign/execute/recover no existen en el harness; el 404 demuestra ausencia de rutas de prueba, no una prueba funcional de autorización de todas las APIs de producción. La migración debe aplicarse a una D1 aislada y enlazarse a un Worker de staging mediante autorización específica antes de afirmar integración runtime real.

### Estado de cierre actualizado

| Control | Estado |
|---|---|
| Ruleset de main activo y 4 checks requeridos | PASS de configuración observada |
| Revisión independiente obligatoria | OPEN — approvals requeridas = 0 |
| DC-PQ emisión/firma/transporte/verificación en workerd local | Implementado en rama; pendiente CI |
| DC-PQ con KMS/HSM y trust/timestamp externos | OPEN |
| Recovery Journal D1 adapter + test local persistente | Implementado en rama; pendiente CI |
| RecoveryWorkflow real desplegado con D1 | OPEN |
| Tenant isolation de todas las operaciones reales de Recovery | OPEN |

No se incrementa el porcentaje operativo hasta que los workflows finalicen y las limitaciones de signer/Workflow runtime se cierren con evidencia.


### 4. CI completado — DC-PQ y Recovery Journal D1 (solo local)

Fecha: 2026-12-29. Evidencia GitHub Actions:
- Workflow: **Cloudflare CI #1433**, run ID `52426119130`.
- Commit evaluado: `fdb24b6654aad54a36042bd4d0ba7e7b8af88fcb`.
- Resultado del workflow: `completed / success`.
- Job `Typecheck and Wrangler dry run`: SUCCESS. Incluye TypeScript check, suites de seguridad/regresión, validación de bundles Wrangler en dry-run, **Isolated PQC lab and DC-PQ DecisionCertificate end-to-end (local workerd only)** y **Recovery Journal D1 persistence, restart, idempotency, and tenant isolation (local D1 only)**; ambos pasos terminaron SUCCESS.
- Los cinco jobs Miniflare (AUPC receipt SQLite DO, SAFETY DO directo, Worker+SAFETY DO, sovereign key registry DO y issuer identity SQLite DO) terminaron SUCCESS.
- Workflows asociados al mismo commit también completaron SUCCESS: RAG Tenant Isolation TDD, Supply Chain Assurance, Engineering API CI, audit-only staging validation, Dependency Vulnerability Audit, P1 Governance Integration, Stage 9C Queue and Recovery Contract, Observability Anomaly Tests, Secret Leak Scan, Stage 9C Mission Issuer Boundary y P1 Full Governance/AUPC Integration.

**Conclusión:** el fallo de tipado de JWK quedó corregido y el CI de la rama vuelve a verde. Se acredita DC-PQ E2E en workerd local y Recovery Journal D1 en harness D1 local. Esto NO prueba KMS/HSM real, Cloudflare Workflow runtime desplegado con D1, staging live, ni producción. No se ejecutó despliegue ni migración productiva.

### Estado posterior a CI

| Control | Estado |
|---|---|
| TypeScript + Cloudflare CI #1433 | PASS |
| DC-PQ ML-DSA-65 emisión/firma/transporte/verificación independiente en workerd local | PASS — local only |
| Vectores negativos DC-PQ | PASS — local only |
| Recovery Journal D1: persistencia/reinicio/idempotencia/aislamiento en D1 local | PASS — local only |
| Miniflare AUPC / SAFETY / Sovereign Registry / Issuer Identity DO | PASS |
| KMS/HSM y trust/timestamp externos | OPEN |
| RecoveryWorkflow real desplegado con D1 | OPEN |
| Aprobación independiente obligatoria en ruleset | OPEN |
| Preparación de producción | NO-GO |

---

## Revalidación posterior — PR #391 y controles vigentes

Fecha de consulta: 2026-12-29. Esta sección supersede cualquier estado anterior de CI que figure como “pendiente” en las secciones históricas.

### Integridad de rama y PR
- PR #391 permanece `open`, `draft=true`, `merged=false`.
- Head: `7d64cab7785524a88ade1817231c2f10cd8e70d7`.
- Base/main: `3ccae5437d3434209c2cfd222d5daa7b7d8e20d8`; coincide con el SHA de `main` observado en esta revalidación.
- No se modificó `main`, no se fusionó la PR, no hubo despliegues, cambios de bindings/secrets ni migraciones D1 productivas.

### CI de la revisión actual
- Cloudflare CI #1434, run ID `52427870772`: `completed / success`.
- Job `Typecheck and Wrangler dry run`: SUCCESS.
- Pruebas DC-PQ ML-DSA-65 E2E en workerd local: SUCCESS.
- Recovery Journal D1, persistencia/reinicio/idempotencia/aislamiento en D1 local: SUCCESS.
- Cinco jobs Miniflare de AUPC, SAFETY, Sovereign Key Registry e Issuer Identity: SUCCESS.
- Checks requeridos visibles en el commit: `cloudflare CI`, `Execute RAG isolation red-team tests`, `Deterministic anomaly evaluator tests` y `Dependency audit, SPDX SBOM, and Worker bundle`: SUCCESS.
- Verificación SLSA firmada e independiente: SKIPPED en este run; no contabilizar como PASS ni como SLSA L3.

### Ruleset de main — lectura actual
- Ruleset `Protect-stage0-gate`, ID `30753197`: `active`, aplicado a `refs/heads/main`.
- Reglas: bloqueo de deletion y non-fast-forward, PR obligatorio, resolución de conversaciones, CODEOWNERS review y checks requeridos.
- Bypass actors: ninguno; la conexión consultada informa `current_user_can_bypass=never`.
- Brecha persistente: `required_approving_review_count=0` y `require_last_push_approval=false`. No existe aprobación independiente obligatoria. La lista de reviews de PR #391 está vacía en esta consulta.

### Dictamen de esta ronda
- Evidencia local de DC-PQ y D1: PASS.
- CI requerido visible: PASS.
- Revisión independiente: OPEN.
- KMS/HSM de producción, timestamp externo confiable y registro productivo de claves: OPEN.
- Recovery Workflow runtime real enlazado a D1 en staging: OPEN.
- SLSA firmado/independientemente verificado: SKIPPED en el run actual; L3 no acreditado.
- Producción: NO-GO.

Esta revalidación no aumenta el porcentaje de preparación operativa: CI verde local no demuestra runtime desplegado ni custodia criptográfica productiva.

---

## Evidencia adicional — RecoveryWorkflow real + D1 local, integridad y tenant-scope

Fecha: 2026-12-29. Revalidación de solo lectura de GitHub Actions y PR #391.

- Workflow: **ASTON Recovery Workflow Local Runtime**, run #19, ID `52440569347`.
- Commit probado: `59fe960fa7ca443dc75f4ebe045e639dbe0d4ee1`.
- Resultado: `completed / success`.
- Job `RecoveryWorkflow on local workerd + D1 (no remote bindings)`: SUCCESS.
- Pasos `Install locked dependencies` y `Execute real RecoveryWorkflow against isolated local D1`: SUCCESS.
- La suite ejecuta el `RecoveryWorkflow` real en `workerd` local, con binding D1 simulado/aislado y sin bindings remotos.

### Cobertura agregada al test del Workflow

- Ejecución aprobada: el Workflow completa y persiste el journal.
- Fallo de escritura D1: el Workflow termina en error (fail-closed), sin fallback silencioso a R2.
- Timeout de aprobación: registra `not_approved` y no autoriza remediación.
- Lectura tenant-scoped mediante `readRecoveryJournalD1`: tenant propietario obtiene su registro; tenant distinto obtiene `null`.
- Integridad del payload: tras alterar `payload_json`, la lectura rechaza el registro con `recovery_journal_payload_digest_mismatch`.
- El payload persistido no contiene `mission_token`.

**Conclusión acotada:** se acredita ejecución del Workflow real en runtime local `workerd` y persistencia contra D1 local aislada, incluyendo fail-closed, timeout de aprobación, lectura tenant-scoped y detección de alteración. No acredita D1 remota/productiva, Worker desplegado, KMS/HSM, timestamp externo, ni autorización de todas las APIs de producción.

### Estado de PR y límites operativos

- PR #391 verificada: `open`, `draft=true`, `merged=false`.
- Head verificado: `59fe960fa7ca443dc75f4ebe045e639dbe0d4ee1`; base `main`: `3ccae5437d3434209c2cfd222d5daa7b7d8e20d8`.
- No se modificó `main`, no se fusionó la PR, no se desplegó ningún Worker y no se alteraron bindings, secrets ni D1 productiva.
- La migración `0004_recovery_workflow_journal.sql` sigue sin aplicarse a D1 productiva.
- Siguen abiertos KMS/HSM productivo, trust/timestamp externo, revisión independiente obligatoria, SLSA L3 y validación de release digest contra Worker desplegado.
- Dictamen de producción: **NO-GO**.

Esta evidencia local no debe presentarse como certificación de producción ni como prueba de staging/live.

---

## Estado consolidado de Etapa 0 — evidencia CI #1433 y Recovery Workflow #19

Fecha de consolidación: 2026-12-29. Rama: `chore/stage0-main-governance-and-pqc-e2e`. Esta sección es el resumen vigente de evidencia de esta ronda; los apartados anteriores conservan el historial de auditoría.

### Evidencia exacta — Cloudflare CI #1433

- Workflow: **Cloudflare CI #1433**; run ID: `52426119130`; commit evaluado: `fdb24b6654aad54a36042bd4d0ba7e7b8af88fcb`.
- Estado general observado: `completed / success`.
- Job **Typecheck and Wrangler dry run**: `success`. El paso **TypeScript check** y los pasos de regresión/seguridad finalizaron en `success`.
- Paso **Isolated PQC lab and DC-PQ DecisionCertificate end-to-end (local workerd only)**: `success`. Incluye emisión, firma, serialización y verificación independiente DC-PQ/ML-DSA-65, junto con los vectores negativos de payload alterado, firma alterada, clave expirada y downgrade perfil/algoritmo.
- Paso **Recovery Journal D1 persistence, restart, idempotency, and tenant isolation (local D1 only)**: `success`.
- Cinco jobs Miniflare/Durable Objects: AUPC receipt SQLite DO, SAFETY DO directo, Worker + SAFETY DO, sovereign key registry SQLite DO e issuer identity SQLite DO: todos `success`.
- Workflows complementarios observados en `success`: RAG Tenant Isolation TDD, Supply Chain Assurance, Engineering API CI, audit-only staging validation, Dependency Vulnerability Audit, Secret Leak Scan, P1 Governance Integration, Stage 9C Queue and Recovery Contract, Observability Anomaly Tests, Stage 9C Mission Issuer Boundary y P1 Full Governance/AUPC Integration.

**Alcance:** los tests DC-PQ y Recovery Journal referidos en este run se ejecutaron en workerd/Miniflare y D1 locales. Este resultado no acredita custodia KMS/HSM real, un Worker desplegado, D1 remota ni certificación de producción.

### Evidencia exacta — ASTON Recovery Workflow Local Runtime #19

- Workflow: **ASTON Recovery Workflow Local Runtime**, run #19; ID `52440569347`; commit probado: `59fe960fa7ca443dc75f4ebe045e639dbe0d4ee1`.
- Job **RecoveryWorkflow on local workerd + D1 (no remote bindings)**: `completed / success`.
- Instalación de dependencias bloqueadas y ejecución **Execute real RecoveryWorkflow against isolated local D1**: `success`.
- Se ejecutó la clase real `RecoveryWorkflow` desde el entrypoint del Worker en workerd local, con `remoteBindings: false` y D1 local aislada.
- Persistencia del journal desde el paso real del Workflow: `PASS`.
- Lectura con `readRecoveryJournalD1`: el tenant propietario recupera su registro y otro tenant recibe `null`: `PASS`.
- Integridad: al alterar `payload_json` sin cambiar el digest, la lectura rechaza el registro con `recovery_journal_payload_digest_mismatch`: `PASS`.
- Casos negativos del runtime: fallo de escritura D1 produce error fail-closed; timeout de aprobación registra `not_approved` y no autoriza remediación: `PASS`.

**Alcance:** esta es evidencia del Workflow real en runtime local, no de un Workflow desplegado ni de D1 real de staging/producción. No se habilitaron bindings remotos ni se desplegó un Worker.

### Avance declarado

**Etapa 0 — Cierre de Fundación: 57 %.**

El 57 % representa avance de ingeniería/evidencia de esta etapa en la rama de trabajo. No representa preparación operativa de producción. La preparación operativa desplegada, la custodia criptográfica real, la revisión independiente y la certificación siguen pendientes. Dictamen de producción: **NO-GO**.

### Checklist — controles cerrados con evidencia en PR #391

- [x] DC-PQ / ML-DSA-65: emisión, firma y verificación independiente en workerd local.
- [x] Vectores negativos DC-PQ: payload y firma alterados, clave expirada y downgrade rechazados.
- [x] Recovery Journal D1 local: persistencia, idempotencia, conflicto, aislamiento por tenant y recuperación tras reinicio en el harness de integración local.
- [x] RecoveryWorkflow real: ejecución en workerd local y escritura mediante el paso real de journal a D1 local aislada.
- [x] Lectura tenant-scoped y verificación SHA-256 del payload en el lector de producción ejercitadas por el test local.
- [x] Fallo D1 fail-closed y timeout de aprobación sin autorización de remediación.
- [x] TypeScript, dry-run y jobs Miniflare/Durable Objects citados en Cloudflare CI #1433: PASS.
- [x] Evidencia de los dos runs registrada en este expediente.

Estos controles están acreditados en la rama/PR y no deben describirse como desplegados en `main` mientras PR #391 siga Draft y sin merge.

### Checklist — bloqueos abiertos para avanzar del 57 % al 75–80 %

- [ ] **RecoveryWorkflow contra D1 real de staging:** ejecutar una validación desplegada con D1 aislada real, migración aditiva revisada, binding dedicado y evidencia de persistencia/reinicio/tenant-scope. No se creó ni se desplegó un Staging Worker en esta ronda. Esta actividad queda bloqueada hasta autorización expresa; no habilitar un Worker de staging por iniciativa propia.
- [ ] **Custodia real KMS/HSM para ML-DSA-65:** integrar un proveedor de claves compatible, mantener la clave privada fuera del Worker, demostrar firma y verificación independiente con clave bajo custodia real, rotación/revocación y manejo fail-closed. Los tests del adaptador no equivalen a custodia real.
- [ ] **SLSA firmado en CI:** completar jobs de generación de provenance firmada y verificación independiente para una release versionada; verificar digest de artefacto contra el bundle/Worker desplegado. Los jobs omitidos/skipped no cuentan como PASS ni acreditan SLSA L3.
- [ ] **Aprobación independiente en Ruleset:** actualmente `required_approving_review_count=0`. Cuando se incorpore un segundo revisor independiente, actualizar la política a `required_approving_review_count: 1` y verificar que la aprobación no sea autorreferente. No cambiar el ruleset en esta tarea.
- [ ] **Trust/timestamp externo y registro productivo:** demostrar integración real con el registro soberano de claves y verificador de timestamp independiente; el uso de resolvers/fixtures locales no cierra este control.
- [ ] **Revisión técnica independiente y preparación de certificación:** revisión de código, evidencia reproducible, límites operativos y paquete de presentación INCIBE. La certificación no está concedida ni se presume por CI verde.

### Verificación de alcance de PR #391

Consulta de archivos cambiados en PR #391: 24 rutas. Todas corresponden a los componentes declarados de Etapa 0: workflows CI/toolchain/runtime, configuración de test, dependencias bloqueadas, adaptador/migración D1, perfil DC-PQ, pruebas locales y documentación de aseguramiento. No aparecen rutas con nombres de artefactos temporales, volcados, logs, credenciales ni archivos de entorno local.

No se detectaron cambios de alcance ajeno en la lista de archivos revisada. La migración `0004_recovery_workflow_journal.sql` está versionada como artefacto aditivo, pero no fue aplicada a D1 productiva. La automatización de lockfile se limita al manifiesto de dependencias de la rama; debe permanecer bajo revisión como parte de PR #391.

### Estado de gobernanza y disposición

- PR #391: debe permanecer `open`, `draft=true`, `merged=false`.
- Base observada: `main` en `3ccae5437d3434209c2cfd222d5daa7b7d8e20d8`.
- Sin merge, despliegue, migración productiva, cambio de secrets/bindings, activación de queue consumers ni modificación de ruleset en esta actualización.
- Disposición: **lista para revisión técnica final del usuario; no autorizada para merge**.
