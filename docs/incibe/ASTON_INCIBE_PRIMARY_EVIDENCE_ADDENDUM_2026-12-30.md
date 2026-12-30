# INCIBE — Anexo de evidencia primaria AUPC y procedencia

**Fecha de verificación:** 2026-12-30  
**Base:** `main` en `4090c6b6bda307e557839b9048617e5fc8888f28`  
**Propósito:** adjuntar referencias reproducibles de CI a la matriz INCIBE sin ampliar el alcance de lo que esas pruebas demuestran.

## 1. AUPC v1 — persistencia y verificación

### PR #128 — SDK/verificador independiente y recibos durables

- PR: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/pull/128
- Merge commit: `44f7154678a50f577a8b0922473da44b7247eef8`
- Workflow run: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/47604786608
- Job Miniflare AUPC receipt SQLite Durable Object: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/47604786608/job/145940836902
- Job Typecheck and Wrangler dry run: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/47604786608/job/145940837221

Evidencia observada en los logs:

- Recibos AUPC insertados durablemente en objetos SQLite aislados por tenant.
- La emisión duplicada devolvió el recibo original después del reinicio del Worker.
- La consulta cross-tenant no reveló recibos.
- La evidencia alterada fue rechazada.
- En el job de pruebas de emisión/verificación AUPC: 36 tests, 36 pass, 0 fail.
- El mismo job ejecutó además los controles indicados en su lista de pasos; no atribuir el total 36/36 a todo el workflow.

**Clasificación:** CI-tested en Miniflare/local workerd. No es validación de producción ni evaluación independiente.

## 2. Registro soberano de claves

### PR #130 — registro de claves y trust bundle

- PR: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/pull/130
- Merge commit: `3e50913df97e63e3842a82c0aec421860431c9a1`
- Workflow run: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/47606854685
- Job Miniflare sovereign key registry SQLite Durable Object: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/47606854685/job/145947323274

Evidencia observada en los logs:

- Se agregaron eventos REGISTERED, ACTIVATED y REVOKED.
- El historial SQLite sobrevivió al reinicio del Worker.
- La proyección de revocación se verificó por separado.

**Clasificación:** CI-tested en Miniflare/local workerd. No es verificación de KMS/HSM productivo ni certificación externa.

## 3. Procedencia y emisión DC-1

### PR #289 — reserva de idempotencia antes de firmar

- PR: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/pull/289
- Merge commit: `81b4ffa841e558e990ef7b20bdab8fe65ac81443`
- Workflow run: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/49105345007
- Job Typecheck and Wrangler dry run: https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/49105345007/job/151059020225

El job terminó exitosamente y sus logs registran, entre otros grupos, pruebas de caracterización de certificados de procedencia, emisión durable DC-1, reserva de idempotencia, adaptador de confianza y verificación OTS. Los grupos visibles de certificados/OTS reportan sus propios resultados sin fallos.

**Clasificación:** CI-tested para el commit indicado. Esta evidencia no acredita por sí sola SLSA L3, operación productiva, KMS/HSM real ni PQC end-to-end. No reutilizar cifras históricas 13/13 o 50/50 como resultado de este run sin adjuntar el artefacto exacto que las respalde.

## 4. Separación respecto del Durable Execution Engine

Estas ejecuciones validan AUPC, persistencia de recibos, registro de claves y flujos DC-1. **No identifican ni demuestran** el supuesto Durable Execution Engine con SQLite, leases, recuperación de workers y suite histórica 20/20.

La atribución a PR #83 fue retirada en PR #414 porque #83 trata de observabilidad/D1 health y auditoría tenant-scoped. PR #380 solo demuestra el contrato de acknowledgement/retry del consumidor Queue. La evidencia primaria del motor continúa pendiente: PR/commit, workflow run, job y artefacto exactos.

## 5. Límites institucionales

- Miniflare/local workerd no equivale a staging remoto ni producción.
- Un job verde valida únicamente los pasos que ejecutó.
- No declarar certificación INCIBE, evaluación independiente, SLSA L3 ni PQC E2E completo a partir de este anexo.
- Mantener INDETERMINATE cuando falte evidencia suficiente.
