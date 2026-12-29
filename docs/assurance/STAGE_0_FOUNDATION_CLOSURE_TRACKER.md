# ASTON OS 15.5 — Etapa 0: Tracker de Cierre de Fundación

**Estado general:** EN CURSO — NO-GO para producción.  
**Rama de trabajo:** `roadmap/omega-master-roadmap`.  
**Base de código:** ASTON OS 15.5; evolución acumulativa, sin reemplazo de arquitectura.

Este tracker convierte la Etapa 0 de la hoja de ruta ASTON OMEGA + Q-Lock en tareas secuenciales y evidencia verificable. Es un documento de ejecución, no una autorización de cambios productivos.

## Orden de trabajo

### 0A — Gobierno de main (bloqueo prioritario)
**Estado: BLOQUEADO — requiere acción con permisos de administración GitHub.**

Evidencia de lectura GitHub consultada al iniciar este tracker:
- Rama predeterminada: `main`.
- SHA observado: `1bd6caca7c78eb0fb1d71bfe99b168a31619893c`.
- `protected=false`; protección deshabilitada; required status checks vacíos.
- No se ha cambiado la configuración.

Acciones requeridas por un administrador:
1. Activar protección de `main` o ruleset equivalente.
2. Exigir Pull Request y al menos una aprobación humana.
3. Exigir checks CI relevantes y que estén actualizados con la última revisión.
4. Restringir force-push y borrado de `main`.
5. Deshabilitar auto-merge o demostrar que no puede eludir las aprobaciones requeridas.
6. Revisar CODEOWNERS y permisos de bypass.
7. Probar que una fusión sin aprobación/checks sea rechazada.

**Evidencia de cierre:** lectura posterior de configuración + prueba de rechazo; captura/export de configuración o respuesta API. No se considera cerrado por crear un archivo de política.

**Límite de ejecución:** la integración disponible permite lectura de configuración, pero no administrar branch protection/rulesets. No intentar sortear esta limitación mediante cambios de workflows o commits a main.

### 0B — Identidad, autorización y aislamiento
**Estado: EN VALIDACIÓN — existen regresiones CI; falta consolidar una matriz de cobertura extremo a extremo.**

Acciones:
1. Mapear fuentes de identidad autenticada y claims de tenant/subject.
2. Mapear roles y capacidades; comprobar separación executor/policy-admin.
3. Verificar Control Gate y SafetyInterlock para allow/deny/indeterminate.
4. Ejecutar regresiones AUPC, tenant isolation, provenance quarantine y límites de emisión.
5. Probar entradas ausentes, inválidas, expiradas, revocadas, replay y cross-tenant.
6. Registrar qué pruebas son unitarias, estáticas, mock, SQLite, CI o live integration.

**Evidencia de cierre:** matriz requisito→test→resultado→commit, con pruebas negativas y sin resultados positivos derivados de datos no autenticados.

### 0C — Cadena criptográfica poscuántica
**Estado: ABIERTO — no declarar ML-DSA-65 extremo a extremo sin evidencia completa.**

Acciones:
1. Inventariar todos los productores y verificadores de certificados/recibos de decisión.
2. Identificar el algoritmo efectivo en cada frontera, formatos, versionado y negociación.
3. Eliminar fallback/downgrade silencioso en rutas de firma y verificación.
4. Verificar ML-DSA-65 extremo a extremo con vectores válidos, alterados, claves revocadas y perfiles/versiones no permitidos.
5. Mantener distinción funcional: ML-DSA-65 y SLH-DSA son algoritmos de firma; ML-KEM-768 es encapsulación de claves.
6. Verificar custodia de claves privadas y documentar los límites actuales del adaptador KMS.

**Evidencia de cierre:** prueba interoperable emisor→serialización/transporte→verificador, perfil explícito, artefactos y logs reproducibles, fallos negativos demostrados.

### 0D — Recovery JOURNAL y persistencia D1
**Estado: ENSAYO SQL APROBADO; ADAPTADOR/WORKFLOW LIVE PENDIENTE.**

Evidencia disponible:
- D1 aislado `aston-d1-rehearsal` creado con autorización.
- Migration 0004 aplicada solo a la base de ensayo.
- SQL live: inserción, retry idempotente, no sobrescritura ante colisión, aislamiento tenant y CHECK de digest verificados; fixtures sintéticos eliminados.
- Tests locales del adaptador incluyen fallo de insert, read-after-write ausente, excepciones de transporte/SQL, canonicalización estable e identidad inválida.
- Test estático confirma wiring de identidad autenticada y orden posterior a aprobación humana.
- GitHub Actions run `52414955675`: los tres jobs terminaron SUCCESS.

Pendiente:
1. Ejecutar el RecoveryWorkflow real con binding D1 aislado en un Worker de ensayo separado.
2. Validar token/claims, ejecución, aprobación humana, persistencia, readback e integridad.
3. Probar restart/retry y fallo de D1.
4. Documentar rollback y límites del ensayo.

**Gate:** crear configuración/bindings o desplegar un Worker de ensayo requiere autorización específica adicional. No tocar Worker productivo, D1 productivo ni R2.

### 0E — Supply chain y release
**Estado: PARCIAL — evidencia L2 reportada; L3 no demostrado.**

Acciones:
1. Revalidar SBOM, checksums, provenance firmada y verificación independiente.
2. Probar aislamiento del build y control de credenciales.
3. Vincular digest de artefacto con release versionada y Worker desplegado.
4. Ensayar rollback sin cambiar producción.
5. Declarar únicamente el nivel SLSA demostrado.

### 0F — Observabilidad y operación
**Estado: PARCIAL — instrumentación existente, cobertura operativa incompleta.**

Acciones:
1. Inventariar logs, traces, métricas, Analytics Engine y alertas activas.
2. Verificar freshness y consultas sobre datos recientes.
3. Definir alertas accionables con propietario, severidad y runbook.
4. Simular alertas sin activar remediación automática.
5. No activar consumidores de colas ni cron de producción.

## Registro de evidencia CI reciente

| Evidencia | Resultado | Alcance real |
|---|---|---|
| Run 52414955675 — Recovery JOURNAL D1 local SQLite contract | SUCCESS | Contrato local y pruebas estáticas del wiring |
| Run 52414955675 — Identity, Recovery and tenant isolation regression | SUCCESS | Suites de regresión CI |
| Run 52414955675 — Cryptographic trust, provenance and observability regressions | SUCCESS | Suites de regresión CI |
| Ensayo SQL D1 `aston-d1-rehearsal` | PASS | SQL live en DB aislada; no Workflow Worker E2E |

## No-go explícitos
- No aplicar migration 0004 a D1 productivo.
- No desplegar ni modificar bindings/secrets de Worker productivo.
- No reactivar R2 ni realizar cambios de facturación.
- No activar colas, consumidores ni remediación automática.
- No crear PR ni fusionar cambios sin autorización humana específica.
- No declarar ML-DSA-65 E2E, KMS/HSM productivo, SLSA L3 ni Recovery E2E sin evidencia correspondiente.

## Criterio para pasar a Etapa 1
Etapa 0 se cierra únicamente cuando 0A–0F tengan evidencia suficiente, los bloqueos críticos estén resueltos y un paquete de aceptación identifique claramente pruebas, entorno, commit, limitaciones y riesgos residuales. Hasta entonces O1/Q0/Q1 pueden planificarse, pero no se abre expansión de etapas posteriores.
