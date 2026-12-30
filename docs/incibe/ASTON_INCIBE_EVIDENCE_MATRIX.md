# ASTON OS 15.5 — Matriz de evidencia técnica para INCIBE

- **Estado:** borrador de expediente; requiere revisión técnica y validación independiente.
- **Base de referencia:** `main` después de la fusión del runbook INCIBE (#409).
- **Alcance:** evidencia disponible de ASTON OS 15.5; no es certificación, auditoría externa ni declaración de producción completa.
- **Regla de lectura:** distinguir siempre Implemented, CI-tested, Staging-validated, Production-verified e Independently assessed. No elevar un estado sin evidencia específica.

## 1. Matriz requisito → control → código → prueba → evidencia → riesgo

| Requisito / propiedad | Control ASTON | Ubicación / componente conocido | Prueba o ejecución | Evidencia | Estado demostrado | Riesgo pendiente / límite |
|---|---|---|---|---|---|---|
| Persistencia y recuperación de ejecuciones | Journal durable; recuperación en invocación nueva | RecoveryWorkflow; adaptador D1; `recovery_workflow_journal`; workflow `recovery-workflow-staging-validation.yml` | Runs [#52652997456](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52652997456) and [#52659163191](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52659163191); repeat run on `main` at commit `58c46c3c3bd44d94bfa69ce0e1df9b34c9fab2cf` | Cinco controles PASS; recuperación posterior al commit durable | **Staging-validated** | Interrupción lógica controlada, no crash abrupto real; no demuestra recuperación regional ni producción |
| Idempotencia y conflicto | Reintento no duplica; payload distinto con misma identidad se rechaza | RecoveryWorkflow / journal | Run #52652997456 | Logs de retry sin fila duplicada y conflicto rechazado | **Staging-validated** | Repetir en nuevos escenarios y ampliar cobertura de concurrencia/operación |
| Aislamiento multi-tenant | Lecturas/listados limitados al tenant | RecoveryWorkflow; pruebas de aislamiento | Run #52652997456 | Lecturas cruzadas nulas y ausencia de IDs ajenos en listados | **Staging-validated** | No equivale a evaluación independiente completa de todas las rutas multi-tenant |
| Integridad de evidencia | Digest SHA-256 y rechazo de payload alterado | RecoveryWorkflow / validación de digest | Run #52652997456 | Alteración detectada; digest mismatch; payload original restaurado | **Staging-validated** | No es una auditoría criptográfica independiente del diseño completo |
| Fallo seguro de persistencia | Fail-closed ante error D1; no declarar persistencia falsa ni fallback R2 | RecoveryWorkflow / adaptador D1 | Run #52652997456 | Fallo D1 inyectado; error propagado; no fallback R2 | **Staging-validated** | Fallo inyectado, no caída real del proveedor; R2 fuera del alcance de esta prueba |
| Limpieza y preservación de evidencia previa | Prefijo único; cleanup acotado; baseline/sentinel preservados | Runner del workflow de staging | Run #52652997456 | `remaining=0`; `preserved_previous_evidence=1`; filas antes/después 4/4 | **Staging-validated** | Repetir el procedimiento antes de cada demo; no generalizar a limpieza de otros entornos |
| Aprobación humana / separación de funciones | Rechazar requester=approver; distinguir actor/requester; rechazar approver=creator | `src/do/safety-interlock.ts`; `src/routes/defense.ts`; `src/agents/governed.ts` | Run [#52478804363](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52478804363) | 19 assertions reportadas sin fallos, skips ni cancelaciones | **CI-tested** | No es evaluación independiente ni prueba de todos los flujos de autorización en producción |
| Ejecución durable / recuperación de workers (hito histórico) | Persistencia SQLite, idempotencia por tenant, leases/retries y recuperación | Durable Execution Engine (identificación exacta de PR/commit aún no corroborada) | Suite 20/20 reportada históricamente; falta recuperar run, job, SHA y artefacto primarios | El PR #83 no corresponde a este motor: su título y alcance son observabilidad/D1 health y auditoría tenant-scoped. El PR #380 solo añade pruebas del contrato de ack/retry del consumidor de Queue; no demuestra por sí solo persistencia SQLite, leases ni recuperación de workers | **Reported historically — primary evidence pending** | No presentar como CI-tested hasta identificar el commit y la ejecución exactos; separar la evidencia de RecoveryWorkflow staging de este hito histórico |
| Recibos y confianza AUPC | Recibos Ed25519, registro de claves y verificación | PR #100; PR #128; PR #130 | Hito adversarial 57/57 y pruebas OTS/Bitcoin regtest reportadas | Historial técnico y tests del proyecto | **Implemented / CI-tested** (según hito) | Adjuntar enlaces de runs/commits exactos y estado actual de ML-DSA-65; no afirmar PQC E2E completado |
| Procedencia / cadena de suministro | Evidencia de procedencia y controles SLSA | PR #289; workflow de supply chain; PR #304 | Caracterización 13/13 y suite 50/50 reportadas para PR #289 | Commit merged `81b4ffa`; evidencia histórica | **CI-tested** (alcance del commit) | No declarar SLSA L3 hasta verificar requisitos y evidencia sobre `main` |
| Observabilidad | Telemetría y pruebas de anomalías | Etapas 8B/8C; workflows de observabilidad | PRs y checks verdes reportados en historial | Evidencia de CI en los hitos correspondientes | **CI-tested** (alcance histórico) | Consolidar enlaces/retención de artefactos y probar respuesta operativa ante alertas |
| Preparación de demostración | Runbook reproducible, límites explícitos y guion oral | `docs/incibe/ASTON_INCIBE_RECOVERY_DEMO_RUNBOOK.md` | PR #409, fusionada en `main` | Runbook con comandos, cinco controles, cleanup, run/commit de referencia y limitaciones | **Implemented** | Falta ensayo por persona distinta del autor y repetición de demo sobre el SHA que se presente |

## 2. Evidencias primarias disponibles

1. RecoveryWorkflow staging: initial run [#52652997456](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52652997456), followed by repeat run [#52659163191](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52659163191) on `main`, commit `58c46c3c3bd44d94bfa69ce0e1df9b34c9fab2cf`.
2. Aprobación humana: [run #52478804363](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52478804363), commit de rama de pruebas `eefadf97b2c58481de0dbb7e4dfecf0b96ef5ee5`.
3. Runbook de demo: [PR #409](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/pull/409), merge commit `6b1acea9d2f8099f3e24525cd7826cd1c0c051eb`.
4. Procedencia histórica: PR #289, merge commit `81b4ffa` (adjuntar URL de ejecución y artefactos exactos antes de la presentación).
5. Durable Execution Engine: localizar y adjuntar el PR/commit real, run/job de CI y artefacto que respalden la suite 20/20. PR #83 queda excluido como referencia del motor (corresponde a observabilidad); PR #380 se registra únicamente como prueba del contrato de ack/retry de Queue. AUPC y observabilidad: conservar enlaces exactos de commit/run antes de etiquetarlos como evidencia vigente.

## 3. Riesgos y límites que deben declararse

- Staging no equivale a producción verificada.
- La interrupción del RecoveryWorkflow es lógica y controlada; no es un crash real del sistema operativo/runtime ni un desastre regional.
- El fallo D1 se inyecta en la prueba; no es una caída real del proveedor.
- La evidencia de aprobación humana cubre las aserciones indicadas, no todos los procesos de gobierno.
- No afirmar ML-DSA-65 end-to-end, SLSA L3, certificación INCIBE, evaluación independiente ni madurez productiva completa sin evidencia específica.
- Los estados INDETERMINATE deben conservarse cuando la evidencia no permita concluir VALID.

## 4. Acciones para cerrar el expediente

- [x] Repetir RecoveryWorkflow staging sobre `main` en el SHA `58c46c3c3bd44d94bfa69ce0e1df9b34c9fab2cf`; run #52659163191, job `162962900565`, cinco controles PASS y cleanup verificado. Repetir de nuevo si cambia el SHA candidato de la demo.
- [ ] Ensayo por una persona distinta del autor siguiendo el runbook, registrando incidencias y duración (Issue #411 abierto, sin asignar; ingeniero aún pendiente).
- [ ] Recuperar evidencia primaria exacta de Durable Execution Engine (PR/commit/run/job/artefacto); la atribución previa a PR #83 fue retirada por no corresponder al componente.\n- [ ] Completar enlaces exactos de CI/commits para AUPC, procedencia y observabilidad.
- [ ] Adjuntar capturas/logs redactados sin secretos ni datos personales.
- [ ] Asignar responsable y fecha a cada riesgo residual.
- [ ] Revisar que cada afirmación de la presentación tenga una fila de esta matriz y evidencia accesible.

## 5. Criterio de aceptación

El expediente está listo para revisión institucional cuando cada afirmación presentada tenga control, ubicación de implementación, prueba reproducible, evidencia primaria y límite explícito; los enlaces y SHA estén verificados; y una persona independiente pueda reproducir la demo. Este documento por sí solo no aumenta el estado de madurez de ningún control.
