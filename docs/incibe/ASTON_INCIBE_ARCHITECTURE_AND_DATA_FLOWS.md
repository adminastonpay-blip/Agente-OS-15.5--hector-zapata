# ASTON OS 15.5 — Mapa de arquitectura y flujos de datos para INCIBE

- **Estado:** documento de orientación técnica basado en evidencia documental y pruebas citadas; requiere revisión del equipo de ingeniería.
- **Alcance:** arquitectura demostrada para la demo de RecoveryWorkflow y relación con los controles de gobierno/evidencia ya documentados.
- **No constituye:** diagrama exhaustivo de despliegue productivo, inventario completo de activos, threat model formal, certificación ni evaluación independiente.
- **Regla:** distinguir el flujo efectivamente probado de los componentes de plataforma o capacidades cuyo funcionamiento productivo no está demostrado.

## 1. Vista de contexto

ASTON OS 15.5 se presenta en esta etapa como una infraestructura de ejecución gobernada y evidencia verificable. Para INCIBE, la demostración acotada no representa todas las capacidades del sistema: muestra específicamente persistencia, recuperación, idempotencia, aislamiento de tenants, integridad y fallo seguro en un entorno de staging dedicado.

```text
        Operador autorizado
                |
                | workflow_dispatch + confirmación explícita
                v
       GitHub Actions (runner)
                |
                | configuración de staging validada
                | secretos no impresos ni exportados
                v
      RecoveryWorkflow / runner de prueba
                |
                | registro sintético + tenant + digest
                v
       Adaptador de journal durable
                |
                | binding RECOVERY_JOURNAL_DB
                v
       Cloudflare D1 de staging dedicado
       aston-recovery-journal-staging
                |
                | lectura desde invocación nueva
                v
       Verificación / controles de prueba
       - recuperación tras interrupción lógica
       - idempotencia y conflicto
       - aislamiento tenant A / tenant B
       - integridad SHA-256
       - fallo D1 inyectado => fail-closed
                |
                v
       Evidencia de ejecución + cleanup
       - prefijo único por ejecución
       - filas de prueba eliminadas
       - sentinel y baseline preservados
```

**Frontera explícita:** este flujo usa datos sintéticos y D1 de staging. No se conecta a `sos-db`, no despliega un Worker productivo y no demuestra una acción externa real.

## 2. Componentes y responsabilidades demostradas

| Componente | Responsabilidad en el alcance INCIBE | Evidencia / ubicación | Estado admisible |
|---|---|---|---|
| Operador / workflow_dispatch | Iniciar manualmente la prueba con confirmación explícita | `.github/workflows/recovery-workflow-staging-validation.yml`; runbook | Implemented |
| GitHub Actions runner | Validar configuración, ejecutar controles y registrar resultado | Workflow de staging; runs #52652997456 y #52659163191 | Staging-validated |
| RecoveryWorkflow | Persistir y recuperar el registro sintético de ejecución | Runner y suite `tests/recovery-workflow-staging/` | Staging-validated en el alcance probado |
| Adaptador de journal | Leer/escribir registros de recuperación y propagar fallo de persistencia | Binding `RECOVERY_JOURNAL_DB`; migración `0004_recovery_workflow_journal.sql` | Staging-validated en el flujo probado |
| D1 staging dedicado | Persistir journal de recuperación | `aston-recovery-journal-staging`; UUID configurado en secretos/variables del repo | Staging-validated |
| Controles de tenant e integridad | Restringir lecturas y detectar payload alterado | Suite de resiliencia; logs del run | Staging-validated en escenarios sintéticos |
| SafetyInterlock / aprobación humana | Rechazar autoaprobación en los flujos cubiertos | `src/do/safety-interlock.ts`, `src/routes/defense.ts`, `src/agents/governed.ts` | CI-tested; 19 assertions en run #52478804363 |
| AUPC / registro de claves | Recibos, verificación y registro de confianza según hitos históricos | PR #100, #128, #130; matriz de evidencia | Implemented / CI-tested en el alcance histórico; revalidación actual pendiente |
| Durable Execution Engine | Persistencia SQLite, idempotencia, leases/retries y recuperación según suite histórica | PR #83; matriz de evidencia | CI-tested histórico; revalidación del SHA/run pendiente |
| Procedencia / supply chain | Generar/verificar evidencia de procedencia según workflow histórico | PR #289, commit `81b4ffa`; PR #304 | CI-tested histórico; no afirmar SLSA L3 sin evidencia adicional |

Los estados anteriores son locales al alcance y a la evidencia citada. No implican que todos los componentes estén conectados entre sí en una instalación productiva.

## 3. Flujo de datos de la demo

1. El operador dispara el workflow manual desde `main` y confirma expresamente que se trata de un smoke/resilience test de staging.
2. El runner valida nombre, UUID, binding y configuración remota del D1 dedicado. Si detecta `sos-db`, falta de esquema o configuración inconsistente, debe detenerse.
3. La suite genera identificadores y payloads sintéticos bajo un prefijo único por ejecución.
4. RecoveryWorkflow escribe el registro en el journal durable. El test induce una interrupción lógica después del commit.
5. Una invocación Vitest nueva lee el registro persistido y verifica recuperación y digest.
6. La suite comprueba reintento idempotente, rechazo de conflicto, aislamiento entre tenant A y B, detección de alteración y propagación fail-closed de un fallo D1 inyectado.
7. El runner elimina únicamente las filas de su prefijo y verifica que no queden filas de esa ejecución, que el sentinel previo siga presente y que el total de filas de baseline se conserve.

## 4. Datos, secretos y límites de confianza

| Elemento | Tratamiento demostrado / requerido |
|---|---|
| Payloads de prueba | Sintéticos; no se necesitan datos de clientes para esta demo |
| Identidad de tenant | Se usa para comprobar que una lectura no revela registros de otro tenant |
| Digest SHA-256 | Se compara con el payload y se comprueba el rechazo de una alteración |
| Credencial Cloudflare | Secret de GitHub Actions; no debe imprimirse ni adjuntarse a artefactos |
| UUID y nombre del D1 | Variables de configuración; deben coincidir con el recurso de staging autorizado |
| Evidencia de ejecución | Run ID, job ID, SHA, logs redactados y resultado de cleanup |
| Producción | Fuera del alcance; no usar `sos-db`, Worker productivo, secretos productivos ni cambios de configuración de producción |

## 5. Qué no representa este mapa

- No es un diagrama completo de red, despliegue, zonas de confianza ni dependencias de toda ASTON.
- No acredita disponibilidad multi-región, recuperación ante desastre regional ni crash abrupto del sistema operativo/runtime.
- La interrupción probada es lógica y controlada; el fallo D1 es inyectado, no una caída real del proveedor.
- No demuestra ejecución de efectos externos reales.
- No acredita operación productiva de KMS/HSM, ciclo de vida completo de claves, PQC end-to-end, ML-DSA-65 productivo ni SLSA L3.
- No sustituye un threat model formal ni una evaluación independiente.

## 6. Evidencia primaria de referencia

- RecoveryWorkflow inicial: [run #52652997456](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52652997456).
- RecoveryWorkflow repetido: [run #52659163191](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52659163191), job `162962900565`, SHA `58c46c3c3bd44d94bfa69ce0e1df9b34c9fab2cf`.
- Aprobación humana: [run #52478804363](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52478804363).
- Runbook reproducible: [`ASTON_INCIBE_RECOVERY_DEMO_RUNBOOK.md`](./ASTON_INCIBE_RECOVERY_DEMO_RUNBOOK.md).
- Matriz de evidencia: [`ASTON_INCIBE_EVIDENCE_MATRIX.md`](./ASTON_INCIBE_EVIDENCE_MATRIX.md).

## 7. Revisión necesaria

Antes de usar este mapa como lámina institucional, ingeniería debe confirmar que nombres de componentes, rutas, bindings y SHA siguen correspondiendo al commit exacto de la demo. Cualquier flujo no mostrado en la evidencia debe mantenerse fuera de la afirmación de demo.
