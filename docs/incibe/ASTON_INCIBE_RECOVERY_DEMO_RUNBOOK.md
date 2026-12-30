# ASTON OS 15.5 — Guion de demostración técnica INCIBE
## RecoveryWorkflow, control humano y evidencia verificable

- **Estado:** borrador operativo para revisión; no es certificación ni aceptación externa.
- **Rama:** `docs/incibe-recovery-demo-runbook-20261230`
- **Base:** `main` al commit `f1f35738d11018cccbc1a98a736438c41c7408ac`.
- **Entorno de la demo de recuperación:** D1 remoto dedicado de staging `aston-recovery-journal-staging`.
- **Producción:** fuera del alcance. No se usa `sos-db`, no se despliega ningún Worker y no se modifica `wrangler.toml` productivo.

> Este guion describe una demostración técnica acotada con datos sintéticos. No afirma que ASTON haya ejecutado una acción externa real, que esté certificado por INCIBE ni que todos los componentes estén verificados en producción.

## 1. Objetivo de la demostración

Mostrar, en un escenario controlado, que ASTON puede:

1. Persistir un registro de ejecución gobernada en un journal durable.
2. Recuperar el registro desde una invocación de runtime nueva después de una interrupción lógica controlada.
3. Evitar duplicaciones y rechazar conflictos de idempotencia.
4. Restringir la lectura y recuperación por tenant.
5. Detectar alteraciones del payload mediante digest SHA-256.
6. Fallar de forma cerrada cuando la persistencia D1 falla, sin declarar un resultado persistido ni recurrir a R2 como fallback.

La demostración es una prueba de propiedades de persistencia, recuperación, aislamiento e integridad. No demuestra por sí sola disponibilidad de proveedor, recuperación ante desastre regional, crash abrupto del sistema operativo, ni comportamiento de una instalación productiva.

## 2. Arquitectura y recorrido

```text
Escenario sintético
      |
      v
RecoveryWorkflow / ejecución gobernada
      |
      v
Persistencia del journal
      |
      v
D1 staging dedicado
      |
      +---- interrupción lógica tras commit durable
      |
      v
Nueva invocación Vitest / workerd
      |
      +---- recuperar y comprobar digest
      +---- reintento idempotente / conflicto
      +---- aislamiento tenant A / tenant B
      +---- detectar payload alterado
      +---- fallo D1 inyectado => fail-closed
      |
      v
Limpieza acotada por prefijo único
      |
      v
Comprobar cero filas de la ejecución y baseline preservado
```

**Frontera de confianza:** el workflow manual usa credenciales de staging almacenadas como GitHub Actions secrets/variables. El runner comprueba que la configuración apunta al nombre y UUID del D1 dedicado, al binding `RECOVERY_JOURNAL_DB` y a `remote = true`; bloquea una referencia a `sos-db`. El token no se imprime ni se incorpora a los artefactos.

**Datos:** el test genera identificadores y payloads sintéticos bajo un prefijo único por ejecución. No necesita datos de clientes.

## 3. Prerrequisitos y salvaguardas

Antes de repetir la demo:

- Acceso autorizado al repositorio y GitHub Actions.
- Variables de repositorio `STAGING_CLOUDFLARE_ACCOUNT_ID` y `STAGING_D1_DATABASE_ID`, con el UUID del D1 dedicado.
- Secret `STAGING_CLOUDFLARE_API_TOKEN` con permisos mínimos necesarios para ejecutar consultas al D1 de staging.
- D1 staging previamente creado y con la tabla `recovery_workflow_journal`, su índice esperado y la fila sentinel de evidencia previa.
- Migración de staging aplicada previamente por el procedimiento autorizado.
- No copiar tokens ni secretos a terminales compartidos, logs, capturas, documentos o conversaciones.

**Bloqueos fail-closed:** el runner debe detenerse si faltan variables, no hay confirmación explícita, el UUID no es válido, la configuración no coincide con el D1 esperado, aparece `sos-db`, falta el esquema o no existe exactamente una fila sentinel previa. No corregir estos bloqueos apuntando a producción.

## 4. Ejecución reproducible

La validación remota se lanza manualmente desde `main`. En PowerShell:

```powershell
$repo = "adminastonpay-blip/Agente-OS-15.5--hector-zapata"

gh workflow run recovery-workflow-staging-validation.yml `
  --repo $repo `
  --ref main `
  -f confirm_staging_smoke=true

gh run list --repo $repo `
  --workflow recovery-workflow-staging-validation.yml `
  --limit 3
```

Tomar el ID numérico nuevo que devuelve GitHub y observar esa ejecución:

```powershell
gh run watch <RUN_ID> --repo $repo --exit-status
gh run view <RUN_ID> --repo $repo
gh run view <RUN_ID> --repo $repo --log
```

No escribir literalmente `<RUN_ID>` ni `ID_NUEVO`: reemplazarlo por el número real. No reutilizar un ID anterior. El workflow rechaza ejecuciones fijadas a un SHA antiguo; si el código cambió, iniciar un nuevo `workflow_dispatch` desde `main`, no usar “Re-run jobs”.

**Ejecución de referencia ya completada:**

- Workflow: [Run #52652997456](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52652997456)
- Commit ejecutado: `f1f35738d11018cccbc1a98a736438c41c7408ac`.
- Job: `162942555623`.
- Resultado del workflow: `success`.
- D1 informado por el runner: `aston-recovery-journal-staging`.
- Prefijo sintético de esa ejecución: `resilience-test-1798593369057-91f5af5f`.

Para una nueva presentación, usar una ejecución reciente y citar su propio SHA y run ID; la ejecución de referencia no reemplaza la repetición sobre una versión posterior.

**Repetición confirmatoria en `main` (2026-12-29):**

- [Run #52659163191](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52659163191), job `162962900565`.
- SHA ejecutado: `58c46c3c3bd44d94bfa69ce0e1df9b34c9fab2cf` (merge commit de PR #410).
- Resultado: workflow `completed / success`; los cinco controles volvieron a pasar en el D1 dedicado de staging.
- Limpieza: cinco filas sintéticas creadas y eliminadas; `remaining=0`; evidencia previa preservada; total de filas antes/después `4/4`.
- La anotación `ASTON_EXPECTED_INTERRUPTION_AFTER_DURABLE_COMMIT` es el sentinel intencional de interrupción lógica; la verificación posterior se ejecutó en una invocación Vitest nueva.

Esta repetición confirma el comportamiento en el SHA indicado. No sustituye el ensayo independiente ni cambia las limitaciones: interrupción lógica controlada, fallo D1 inyectado, staging no productivo.

## 5. Controles demostrados y evidencia esperada

| Control | Acción sintética | Evidencia esperada en logs |
|---|---|---|
| Persistencia del Workflow | Ejecutar y persistir journal en D1 staging | Test de Workflow pasa; invocación posterior lee el journal |
| 1. Interrupción / recuperación | Commit durable seguido de interrupción lógica controlada; nueva invocación | `EXPECTED_INTERRUPTION_CONFIRMED`; `PASS interruption/restart`; filas y digest sin cambio tras retry |
| 2. Idempotencia / conflicto | Repetir el mismo payload y luego enviar payload distinto con la misma identidad | Reintento no agrega fila; conflicto `recovery_journal_idempotency_conflict` rechazado |
| 3. Aislamiento multi-tenant | Crear registros para tenant A y B e intentar lecturas cruzadas | Lecturas ajenas devuelven null; listados no revelan IDs del otro tenant |
| 4. Integridad | Comparar SHA-256, alterar temporalmente payload y leerlo | `recovery_journal_payload_digest_mismatch`; payload original restaurado |
| 5. Fail-closed | Inyectar fallo D1 en la ruta probada | Error propagado; cero llamadas al fallback R2; ningún falso resultado persistido |
| Limpieza | Eliminar únicamente filas con prefijo único de la ejecución | `CLEANUP_VERIFIED: remaining=0`; baseline antes/después igual; sentinel previo preservado |

En el run #52652997456 los logs mostraron los cinco resultados `PASS`, `ROWS_CREATED_BY_THIS_RUN_BEFORE_CLEANUP=5` y `CLEANUP_VERIFIED: remaining=0; preserved_previous_evidence=1; total_rows_before=4; total_rows_after=4`.

### Interpretación correcta de la interrupción

Vitest intercepta `process.exit()`; por eso el test usa un error sentinel exacto después del commit durable. El runner acepta ese resultado únicamente si encuentra el marcador esperado y el proceso termina con el estado previsto; a continuación inicia otra invocación Vitest para comprobar la recuperación. El mensaje de error del sentinel puede aparecer como anotación en GitHub Actions, aunque el workflow global finalice en verde.

Esto prueba una **interrupción lógica controlada entre commit y acknowledgement**, seguida de recuperación desde una invocación nueva. No debe describirse como un crash real de Cloudflare, caída de máquina, pérdida de región ni terminación abrupta no controlada.

## 6. Control humano y separación de funciones

Hay una evidencia adicional, separada del ensayo de RecoveryWorkflow:

- [Run #52478804363 — Stage 1 human approval evidence](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52478804363).
- Commit de la rama de pruebas: `eefadf97b2c58481de0dbb7e4dfecf0b96ef5ee5`.
- Resultado reportado: 19 assertions, sin fallos, skips ni cancelaciones.
- Cobertura: SafetyInterlock rechaza requester=approver; la ruta de defensa distingue actor y requester confiable; la aprobación de plan gobernado rechaza approver=creator.

Esta evidencia es **CI-tested** en el commit y alcance indicados. No debe mezclarse con la validación remota de D1 ni interpretarse como una evaluación independiente de todos los controles de autorización.

## 7. Guion oral de 5–7 minutos

1. **Problema (45 s):** en sistemas autónomos, una decisión y su evidencia deben sobrevivir a interrupciones, evitar duplicaciones y respetar límites entre tenants.
2. **Qué muestra ASTON (60 s):** el flujo de ejecución gobernada registra un journal durable y permite verificar después qué quedó persistido.
3. **Recuperación (90 s):** mostrar el commit durable, el sentinel de interrupción controlada y la invocación nueva que recupera el registro sin duplicarlo.
4. **Controles adversariales (120 s):** mostrar idempotencia/conflicto, aislamiento multi-tenant, integridad SHA-256 y fail-closed ante fallo D1.
5. **Higiene de evidencia (45 s):** mostrar prefijo de ejecución, cleanup y baseline restaurado.
6. **Límites y próximos pasos (60 s):** explicar qué se probó, qué no se probó y qué requiere validación productiva o independiente.

**Frase recomendada:** “En un entorno remoto de staging aislado, ASTON demostró persistencia y recuperación verificable de un journal sintético, idempotencia, aislamiento entre tenants, detección de alteraciones y comportamiento fail-closed ante un fallo de persistencia inyectado. La interrupción fue lógica y controlada; no presentamos esta prueba como un ensayo de crash real ni como certificación de producción.”

## 8. Clasificación de madurez de esta evidencia

| Afirmación | Estado admisible |
|---|---|
| Código y runner presentes en el commit citado | Implemented |
| Tests automáticos de los controles | CI-tested / Staging-validated según el run citado |
| Ejecución de los cinco controles contra D1 remoto dedicado | Staging-validated |
| Recuperación ante crash abrupto de infraestructura | No demostrado |
| Recuperación ante desastre regional / continuidad multi-región | No demostrado |
| Despliegue y comportamiento equivalentes en producción | No demostrado |
| Certificación o evaluación independiente | No demostrada |

## 9. Evidencias que deben acompañar la presentación

- URL del run de GitHub Actions y SHA exacto.
- Logs del job con los cinco `PASS`, recuperación posterior y limpieza.
- Captura o exportación del resumen del workflow, sin secretos.
- Diagrama de flujo incluido en este documento.
- Evidencia de aprobación humana con su run/commit separado.
- Registro de limitaciones y riesgos residuales.

No incluir tokens, IDs de cuenta sensibles, payloads reales, datos personales, ni afirmar que una captura sustituye los logs completos.

## 10. Criterio de cierre del paquete demo

El paquete se considera listo para ensayo cuando:

- [ ] Una persona distinta del autor puede seguir el guion y localizar cada evidencia.
- [ ] La ejecución citada corresponde al SHA de la versión que se presenta.
- [ ] Los cinco controles y cleanup se ven en los logs completos.
- [ ] La presentación distingue staging de producción y simulación de efecto externo real.
- [ ] Las limitaciones de interrupción lógica y outage inyectado se explican sin ambigüedad.
- [ ] Se ha ensayado el recorrido dentro del tiempo asignado.
- [ ] No hay secretos ni datos reales en las evidencias compartidas.

**Resultado de esta PR:** documentación y guion únicamente. No modifica código de ejecución, workflows, secretos, configuración, D1 ni Workers.
