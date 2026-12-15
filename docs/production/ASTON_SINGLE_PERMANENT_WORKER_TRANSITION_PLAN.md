# ASTON OS 15.5 — Plan seguro de transición a un único Worker permanente

**Fecha:** 2026-12-15  
**Estado:** Propuesta aprobada como dirección arquitectónica; transición operativa pendiente de revisión y autorización por etapas.  
**Repositorio:** `adminastonpay-blip/Agente-OS-15.5--hector-zapata`  
**Worker permanente objetivo:** `agente-os-15-5-hector-zapata`

## 1. Decisión

ASTON OS 15.5 tendrá un único Worker permanente: `agente-os-15-5-hector-zapata`.

No se mantendrá un Worker staging permanente como requisito general para completar CI o producción. Las validaciones se distribuirán así:

1. GitHub Actions CI: lint, typecheck, pruebas unitarias, integración simulada/local, seguridad, supply chain, SBOM/SLSA y guardas de configuración.
2. Entorno local reproducible: pruebas de comportamiento y contratos con dependencias controladas.
3. Wrangler dry-run / validación de configuración: comprobar artefacto y configuración sin publicar.
4. Pruebas temporales aisladas en Cloudflare: únicamente cuando una característica requiera probar comportamiento real de D1, Queues, Durable Objects, Vectorize u otros servicios. Deben usar recursos dedicados y efímeros, nunca recursos de producción.
5. Producción: despliegues controlados del único Worker permanente, después de cumplir los criterios de aceptación y con versión anterior disponible para rollback.

## 2. Límites inviolables durante esta transición

- Mantener privado el repositorio y conservar `main` como rama principal.
- No renombrar, reemplazar, recrear ni eliminar el Worker permanente.
- No modificar el Worker de producción, sus rutas, dominios, variables, secretos ni bindings como parte de esta transición.
- No tocar la base D1 de producción `db1` ni su binding actual.
- No desplegar Workers ni conectar staging a colas, D1, DO, R2 o Vectorize.
- No borrar recursos existentes, aunque parezcan sobrantes: primero inventario, dependencias, retención, costos, propietarios y aprobación específica.
- No revocar ni rotar credenciales como parte de este cambio.
- No fusionar esta propuesta ni ejecutar cambios operativos sin autorización expresa.

## 3. Situación conocida que condiciona el plan

La auditoría de infraestructura del 2026-12-15 encontró:

- El Worker de producción `agente-os-15-5-hector-zapata` utiliza D1 `db1`; ese binding debe permanecer intacto.
- El Worker desplegado `aston-engineering-api-staging` comparte el D1 `db1` de producción. Por ello no es un staging seguro y queda expresamente fuera de uso para pruebas.
- Existe configuración declarativa `wrangler.staging.toml` con un D1 separado y una cola dedicada, pero no hay evidencia de un Worker de integración independiente desplegado y validado con aislamiento integral.
- La configuración `wrangler.audit-only-staging.toml` existe en el repositorio, pero no se ha confirmado su despliegue remoto.
- La cola `aston-os-15-5-integration-staging` existe y no tenía productores ni consumidores en la auditoría. Su existencia no autoriza conectarla ni eliminarla.
- El índice Vectorize de staging se encontró vacío; el aislamiento de identidad/tenant y el modelo de embeddings no quedaron probados.
- La base staging tiene tablas e índices de aplicación, pero no se acreditó historial/procedencia de migraciones.
- PR #313 incorpora una guarda estática de configuración; dicha guarda no demuestra por sí sola el estado real de Cloudflare.

Estos hechos son una fotografía de auditoría y deben revalidarse antes de cualquier operación futura.

## 4. Modelo operativo objetivo

### A. CI obligatorio, sin Worker staging

Cada cambio debe pasar por los controles aplicables:

- instalación reproducible y lockfile;
- lint, formato y TypeScript;
- pruebas unitarias y de contratos;
- suites de seguridad, autorización/RBAC y aislamiento de tenant;
- pruebas de durable execution, recuperación, idempotencia y DLQ;
- AUPC, firmas, verificación independiente y comportamiento fail-closed;
- pruebas criptográficas y de no-downgrade;
- SBOM, provenance SLSA y verificación independiente;
- validación estática de configuraciones y bindings;
- Wrangler dry-run del artefacto candidato.

Un check verde solo acredita el alcance de ese check. No debe describirse como prueba de integración real con Cloudflare si no accedió al servicio real.

### B. Pruebas reales temporales, bajo control

Cuando CI/local no puedan demostrar una integración real:

1. Documentar qué propiedad concreta necesita prueba y por qué.
2. Enumerar todos los recursos que tocará la prueba.
3. Crear recursos temporales dedicados con nombres/IDs inequívocos y permisos mínimos, solo después de aprobación explícita para esa creación.
4. Verificar por API los IDs de cada binding antes de ejecutar pruebas.
5. Prohibir referencias a D1 `db1`, colas compartidas de producción, namespaces DO de producción, rutas y secretos de producción.
6. Ejecutar datos sintéticos no sensibles y pruebas acotadas.
7. Capturar logs, IDs, resultados, hashes y procedencia.
8. Desconectar y limpiar recursos temporales únicamente con autorización específica y después de comprobar que no tienen consumidores ni datos que deban conservarse.

No se requiere mantener un segundo Worker permanentemente. Si una prueba necesita un Worker remoto temporal, debe ser efímero, aislado, aprobado y retirado con procedimiento controlado.

### C. Producción: un Worker, despliegues controlados

- Mantener el Worker productivo existente como único Worker permanente de ASTON OS 15.5.
- Construir y verificar el artefacto antes de desplegar.
- Exigir CI verde y verificación de provenance.
- Revisar el diff de configuración y bindings.
- Establecer ventana, responsable, criterios de salud y umbrales de abortar.
- Conservar referencia exacta a la versión anterior y procedimiento de rollback probado.
- Desplegar solo con autorización explícita para ese despliegue.
- Verificar salud, telemetría, errores y persistencia posterior al despliegue.

## 5. Secuencia de transición (sin mutaciones de Cloudflare)

| Fase | Trabajo | Evidencia de salida |
|---|---|---|
| 0. Congelamiento | Declarar el Worker productivo y sus bindings fuera del alcance de esta transición | Inventario de referencia y prohibiciones documentadas |
| 1. CI | Confirmar que las pruebas locales/CI cubren los contratos requeridos y que PR #313 pasa | Enlaces de ejecuciones y resultados reales |
| 2. Clasificación | Marcar perfiles y workflows de staging como opcionales/no obligatorios, sin borrarlos | Matriz de uso y dependencias |
| 3. Validación temporal | Definir procedimiento de pruebas Cloudflare aisladas por servicio | Runbook, permisos mínimos y criterios de limpieza |
| 4. Release | Formalizar gates, aprobación, health checks y rollback del único Worker | Checklist de release aprobado |
| 5. Cierre | Revisar evidencias y declarar transición completada | Acta de cierre con riesgos residuales |

## 6. Recursos existentes: tratamiento provisional

| Recurso | Tratamiento ahora | Motivo |
|---|---|---|
| `agente-os-15-5-hector-zapata` | Conservar sin cambios | Único Worker permanente |
| D1 `db1` | Conservar sin cambios | Producción; fuera de alcance |
| `aston-engineering-api-staging` | No usar; no modificar ni borrar | Su binding D1 comparte `db1` |
| D1 `aston-rag-staging-db` | Conservar; no conectar ni borrar | Dependencias y retención por revisar |
| Cola `aston-os-15-5-integration-staging` | Conservar desconectada | No tiene consumidor validado; revisar uso/costo |
| Vectorize `aston-rag-staging-index` | Conservar; no modificar | Modelo, tenant isolation y dependencia por verificar |
| Namespaces DO existentes | No tocar | Auditoría los atribuyó al Worker productivo |
| Perfil `wrangler.audit-only-staging.toml` | Conservar como configuración fuente | Despliegue remoto no confirmado |
| Workflows/configs staging | No borrar todavía | Primero clasificar gates, dependencias y referencias |

## 7. Criterios de aceptación

La transición no se considera cerrada hasta que:

- La decisión de un único Worker permanente esté documentada en `main`.
- Ningún workflow obligatorio exija un Worker staging permanente.
- CI cubra y reporte claramente qué valida y qué no valida.
- Las pruebas que necesitan Cloudflare real tengan procedimiento temporal aislado y aprobación explícita.
- Las configuraciones tengan guardas contra IDs/bindings de producción en perfiles de prueba.
- Se confirme por lectura que el Worker productivo y sus bindings no cambiaron durante la transición.
- Exista procedimiento de release y rollback basado en versiones reales.
- Se haya revisado el inventario de recursos staging sin borrar nada automáticamente.
- Todos los checks relevantes estén verdes y exista evidencia verificable.

## 8. Riesgos y controles

- **Riesgo: creer que CI local demuestra integración Cloudflare.** Control: etiquetar explícitamente pruebas simuladas vs. pruebas remotas reales.
- **Riesgo: prueba temporal alcanza producción.** Control: lista permitida de IDs, validación previa de bindings y bloqueo de IDs productivos.
- **Riesgo: quitar staging elimina una validación útil.** Control: retirar solo la obligación de Worker permanente; mantener pruebas y gates equivalentes.
- **Riesgo: borrar recursos con consumidores ocultos o retención necesaria.** Control: inventario y aprobación específica antes de cualquier eliminación.
- **Riesgo: despliegue único sin rollback.** Control: artefacto versionado, provenance, health gates y rollback probado.

## 9. Acciones expresamente fuera de esta propuesta

Esta propuesta no autoriza:
- borrar Workers, D1, colas, Vectorize, R2, Durable Objects ni configuraciones;
- desplegar o cambiar bindings;
- alterar secretos, variables, rutas, DNS o dominios;
- ejecutar migraciones o escrituras en bases remotas;
- rotar o revocar credenciales;
- fusionar cambios en `main`;
- iniciar pilotos o lanzamiento comercial.

## 10. Próximo paso recomendado

Revisar este plan y, una vez aprobado, realizar una auditoría de solo lectura de workflows, scripts y configuraciones para identificar qué referencias a staging son gates obligatorios y cuáles son herramientas opcionales. Después preparar un PR separado y acotado para retirar únicamente la dependencia de staging permanente, conservando todas las pruebas de seguridad y los controles de aislamiento.


## 11. Segunda auditoría de workflows y Preview — 2026-12-15

### Workflows encontrados en `main`

- `.github/workflows/audit-staging-validation.yml` (`ASTON OS Audit Staging Validation`): activo. Se dispara en pull requests a `main` y ejecuta `test:safety`, `test:security`, TypeScript focalizado y `wrangler deploy --dry-run --config wrangler.staging.toml`. Aunque se retire el dry-run de `cloudflare-ci.yml`, este workflow todavía puede mantener staging como validación en todos los PR a `main`.
- `.github/workflows/validate-audit-only-staging.yml`: activo y limitado por paths relevantes y una rama de feature. Ejecuta `npm run check`, `npm run test:staging-boundary`, `npm run test:security` y dry-run de `wrangler.audit-only-staging.toml`. Es validación de código/configuración, no requiere Worker remoto.
- `.github/workflows/deploy-audit-only-staging.yml`: activo, solo `workflow_dispatch`; exige escribir `DEPLOY-AUDIT-STAGING`, valida secretos y ejecuta despliegue remoto más instalación de AUDIT_SECRET. No se activa automáticamente por PR.
- `.github/workflows/deploy-isolated-staging.yml`: activo, solo `workflow_dispatch`; exige escribir `DEPLOY-STAGING`, valida límites de D1 y cola, aplica migraciones remotas y despliega Worker staging. No se activa automáticamente por PR, pero sí puede mutar recursos cuando alguien lo ejecuta.

### Preview en `wrangler.toml`

El perfil de producción contiene overrides `[previews.*]` con D1 staging, Vectorize staging y bindings DO Preview, pero también declara un producer de Preview para `aston-global-queue-preview`. La auditoría previa indicó que la cola compartida `aston-global-queue-preview` tiene al Worker productivo como consumidor. No se debe activar ni probar Preview hasta demostrar aislamiento de esa cola y de los demás bindings. Preview no equivale a un Worker staging permanente y esta observación no autoriza cambios de configuración.

### Límite de verificación de branch protection

Se intentó leer la protección de `main`, pero GitHub respondió 403 `Resource not accessible by integration`. No se pudo determinar si estos workflows están configurados como checks obligatorios. No cambiar triggers, nombres de jobs ni retirar workflows hasta revisar los required status checks desde Settings del repositorio con permisos administrativos.

### Recomendación operativa

1. Mantener el dry-run de producción de `wrangler.toml` como gate obligatorio.
2. Mantener `test:staging-boundary` y `test:security` como validaciones; no retirar cobertura de rutas ni seguridad.
3. Confirmar required status checks de `main` antes de cambiar workflows.
4. Después, preparar un cambio acotado para sacar staging de los gates generales de PR, conservar validaciones locales y el workflow audit-only basado en paths, y mantener despliegues remotos manuales como herramientas no obligatorias.
5. No ejecutar workflows de despliegue ni migraciones remotas. No modificar ni borrar perfiles, Preview bindings o recursos Cloudflare.

**Conclusión:** la decisión de un Worker permanente está aprobada, pero el ajuste de CI queda condicionado a conocer los checks obligatorios de `main` y separar pruebas locales de despliegues remotos.


## 12. Auditoría live posterior a PR #316 — 2026-12-15 04:45–04:47 UTC

Esta sección supersede los puntos de la sección 11 que quedaron desactualizados después de PR #316. Lecturas de GitHub y Cloudflare; no se hicieron mutaciones.

### 12.1 CI y perfiles

- PR #316 quedó incorporado en `main` en el commit `91af9ba97bc4165d07f7d9f02fe70bcd4f3b6bf2`.
- En el workflow posterior al merge, los seis workflows consultados terminaron `success`.
- `.github/workflows/cloudflare-ci.yml` conserva el dry-run del perfil productivo y el dry-run del perfil separado de registro AUPC. Ya no ejecuta dry-run de `wrangler.staging.toml`.
- `test:staging-boundary` y `test:security` permanecen como controles de CI.
- `.github/workflows/audit-staging-validation.yml` sigue disparándose en PR a `main`, pero ahora ejecuta pruebas de seguridad, TypeScript focalizado y `test:staging-boundary`; no despliega ni ejecuta Wrangler dry-run.
- `.github/workflows/validate-audit-only-staging.yml` conserva validaciones locales/estáticas; no ejecuta dry-run remoto.
- `.github/workflows/deploy-audit-only-staging.yml` y `.github/workflows/deploy-isolated-staging.yml` siguen siendo manuales (`workflow_dispatch`). El segundo puede aplicar migraciones remotas y desplegar; no ejecutarlo como parte de CI ni sin autorización operativa específica.
- `wrangler.registry.toml` define `aston-aupc-key-registry` como servicio separado para despliegue futuro, pero ese Worker no apareció en el inventario live de scripts Cloudflare de esta auditoría.

### 12.2 Inventario live de Workers

La API de Cloudflare devolvió dos scripts desplegados en la cuenta:

1. `agente-os-15-5-hector-zapata`: Worker permanente objetivo.
2. `aston-engineering-api-staging`: Worker residual todavía desplegado.

El Worker residual `aston-engineering-api-staging` mantiene un binding `DB` al mismo ID de D1 que producción (`db1`). Su endpoint `workers.dev` aparece deshabilitado, pero el script y su deployment siguen existiendo. Por tanto, no se puede afirmar que la transición a un único Worker esté cerrada. Es un bloqueo de aislamiento P0.

**Tratamiento:** no usar el Worker residual; no desplegarlo, editarlo, desconectarlo ni borrarlo en esta etapa. Preparar primero un inventario de rutas, consumidores, deployments, datos y dependencias; solicitar autorización específica antes de cualquier contención o retiro.

### 12.3 Preview y cola compartida

- La configuración `wrangler.toml` mantiene `previews_enabled` y un producer de Preview dirigido a `aston-global-queue-preview`.
- La lectura live de Cloudflare informa que Preview URLs del Worker productivo están habilitadas.
- El diagrama live detecta una relación entre `aston-global-queue-preview` y el Worker productivo. La auditoría histórica ya había identificado al Worker productivo como consumidor de esa cola.
- La lectura de bindings de la versión productiva muestra el binding normal `ETL_QUEUE` hacia `aston-global-queue`; esto no elimina el riesgo de la ruta Preview configurada por separado.

**Tratamiento:** no habilitar ni probar Preview ni enviar mensajes a `aston-global-queue-preview` hasta demostrar aislamiento completo. No cambiar Preview, bindings ni colas sin una autorización específica.

### 12.4 Configuración sensible y controles de rama

- La lectura live de settings devuelve `API_KEY` como binding `plain_text`, no como `secret_text`. El valor no se copia a este documento. Esto confirma que PROD-001 sigue abierto; requiere plan coordinado de migración de consumidores y almacenamiento seguro. Esta auditoría no rotó ni revocó credenciales.
- El binding live `DB` del Worker permanente sigue apuntando a `db1`; no se modificó.
- GitHub informa que `main` no tiene branch protection habilitada y no tiene required status checks configurados. Por ello, aunque los seis workflows posteriores al merge hayan pasado, GitHub no está haciendo cumplir esos checks como requisito de protección de rama.

**Tratamiento:** configurar protección de `main` y checks requeridos es una tarea administrativa separada. No cambiar settings de GitHub ni credenciales dentro de esta auditoría.

### 12.5 Estado actualizado y criterios pendientes

**Estado de transición: OPEN / BLOCKED.** PR #316 quitó gates de dry-run de staging, pero no completa la transición operativa.

Antes de declarar un único Worker seguro y permanente deben resolverse, con aprobación y evidencia:

1. El Worker residual `aston-engineering-api-staging` que aún comparte D1 `db1` con producción.
2. El camino de Preview hacia la cola compartida consumida por producción.
3. La protección de `main` y los checks obligatorios.
4. PROD-001: migración coordinada de `API_KEY` desde binding `plain_text` a manejo de secreto, sin interrumpir consumidores.
5. El plan de release/rollback basado en versión real y verificación de provenance.

No se borraron Workers ni recursos, no se cambiaron bindings, no se tocaron secretos, no se ejecutaron migraciones y no hubo despliegues.
