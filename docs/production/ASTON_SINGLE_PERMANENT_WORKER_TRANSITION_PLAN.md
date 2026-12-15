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


## 11. Auditoría estática de repositorio — 2026-12-15

Alcance: lectura de `main` y de las ejecuciones asociadas al commit inicial de PR #314. No se ejecutaron comandos contra Cloudflare ni se modificaron recursos remotos.

### Hallazgos confirmados

1. `.github/workflows/cloudflare-ci.yml` contiene dos validaciones Wrangler dry-run en el job `validate`:
   - `npx wrangler deploy --dry-run` para `wrangler.toml` (configuración de producción).
   - `npx wrangler deploy --dry-run --config wrangler.staging.toml` para staging.
   La segunda es una dependencia de CI de la configuración staging, no una prueba de un Worker staging desplegado. La validación de producción debe permanecer obligatoria.
2. `package.json` define `test:staging-boundary`, que ejecuta `tests/staging-route-guard.audit-only.test.mts`. La suite comprueba las rutas permitidas del perfil audit-only, preserva el comportamiento de integración staging y confirma que el guard no restringe el perfil productivo. No aparece invocada en el fragmento revisado de `cloudflare-ci.yml`; se debe decidir su ubicación antes de retirar cualquier perfil.
3. `wrangler.staging.toml` declara un perfil remoto completo con D1, Queue producer/consumer, Vectorize y tres Durable Object bindings. Su presencia en el repositorio no demuestra que el Worker correspondiente esté desplegado o aislado en Cloudflare.
4. `wrangler.audit-only-staging.toml` declara AI y el Durable Object SAFETY, sin D1, Queue, R2 ni Vectorize. Es una configuración fuente, no evidencia de despliegue remoto.
5. `wrangler.toml` incluye overrides de Workers Preview para D1 staging, Vectorize staging y Durable Objects, además de un producer de cola preview. Estos overrides no son un segundo Worker permanente, pero sí son referencias de configuración que deben auditarse por separado; no se deben quitar automáticamente.
6. En la revisión directa de `main`, `package.json` no contiene el script `test:staging-config-isolation` y el archivo `scripts/test-staging-config-isolation.mjs` no pudo recuperarse (404). Por tanto, no se puede afirmar con esta lectura que la guarda estática atribuida previamente a PR #313 esté disponible en el `main` consultado. Hay que reconciliar el estado real de PR #313 antes de depender de esa guarda.

### Estado de las verificaciones de PR #314

Las ejecuciones asociadas al commit inicial de PR #314 se reportaron como fallidas para Cloudflare CI, ASTON OS Audit Staging Validation, ASTON Supply Chain Assurance, RAG Tenant Isolation TDD, ASTON Observability Anomaly Tests, ASTON Engineering API CI, Secret Leak Scan y Dependency Vulnerability Audit. Los endpoints de logs de los jobs consultados devolvieron `BlobNotFound`; por ello no se atribuye una causa a esos fallos ni se declara que el plan haya pasado CI. Esta auditoría documental no corrige ni reintenta esos workflows.

### Consecuencia y siguiente trabajo seguro

- Mantener el dry-run de producción obligatorio.
- Proponer retirar únicamente el dry-run de `wrangler.staging.toml` como gate obligatorio, pero solo después de reemplazar su cobertura necesaria por validaciones estáticas/locales explícitas y revisar el workflow independiente `ASTON OS Audit Staging Validation`.
- Conservar inicialmente `test:staging-boundary`; decidir si debe correr como suite de guardia en CI o quedar como prueba opcional, sin eliminar su cobertura.
- Revisar los workflows restantes y los overrides de Preview antes de proponer cambios.
- No borrar perfiles, scripts, workflows ni recursos Cloudflare en esta etapa.


## 12. Segunda auditoría de workflows y Preview — 2026-12-15

### Workflows encontrados en `main`

- `.github/workflows/audit-staging-validation.yml` (`ASTON OS Audit Staging Validation`): activo. Se dispara en pull requests a `main` y ejecuta `test:safety`, `test:security`, TypeScript focalizado y `wrangler deploy --dry-run --config wrangler.staging.toml`. Por tanto, aunque se retire el dry-run de `cloudflare-ci.yml`, este workflow todavía puede mantener la validación staging en todos los PR a `main`.
- `.github/workflows/validate-audit-only-staging.yml`: activo y limitado por paths relevantes y una rama de feature. Ejecuta `npm run check`, `npm run test:staging-boundary`, `npm run test:security` y dry-run de `wrangler.audit-only-staging.toml`. Es validación automatizada de código/configuración, no requiere Worker remoto.
- `.github/workflows/deploy-audit-only-staging.yml`: activo, solo `workflow_dispatch`; exige escribir `DEPLOY-AUDIT-STAGING`, valida secretos y ejecuta despliegue remoto más instalación de AUDIT_SECRET. No se activa automáticamente por PR.
- `.github/workflows/deploy-isolated-staging.yml`: activo, solo `workflow_dispatch`; exige escribir `DEPLOY-STAGING`, valida límites de D1 y cola, aplica migraciones remotas y despliega el Worker staging. No se activa automáticamente por PR, pero sí tiene capacidad de mutar recursos remotos cuando alguien lo ejecuta.

### Preview en `wrangler.toml`

El perfil de producción contiene overrides `[previews.*]` con D1 staging, Vectorize staging y bindings DO Preview, pero también declara un producer de Preview para `aston-global-queue-preview`. La auditoría previa indicó que la cola compartida `aston-global-queue-preview` tiene al Worker productivo como consumidor. No se debe activar ni probar Preview hasta demostrar el aislamiento de esa cola y de los demás bindings. La existencia de Preview no equivale a un Worker staging permanente; tampoco autoriza cambios en la configuración actual.

### Límite de verificación de branch protection

Se intentó leer la protección de `main`, pero GitHub respondió 403 `Resource not accessible by integration`. No se pudo determinar si los nombres de estos workflows están configurados como checks obligatorios. Por seguridad, no se deben cambiar triggers, nombres de jobs ni retirar workflows hasta revisar la lista de required status checks desde Settings del repositorio con permisos administrativos.

### Recomendación operativa resultante

1. Mantener el dry-run de producción de `wrangler.toml` como gate obligatorio.
2. Mantener `test:staging-boundary` y `test:security` como validaciones de CI; no retirar cobertura de rutas ni seguridad.
3. Antes de cambiar workflows, confirmar los required status checks de `main` en GitHub Settings. La integración conectada no pudo leer branch protection.
4. Tras esa confirmación, diseñar una modificación acotada: sacar staging de los gates generales de PR, conservar validaciones locales y el workflow audit-only basado en paths, y mantener los despliegues remotos manuales como herramientas no obligatorias o deshabilitarlas solo con aprobación específica.
5. No ejecutar `workflow_dispatch` de los deploy workflows ni migraciones remotas. No modificar ni borrar perfiles, Preview bindings o recursos Cloudflare en este paso.

**Conclusión:** todavía no es seguro retirar el dry-run staging de los workflows. La transición arquitectónica a un Worker permanente está aprobada, pero el ajuste de CI queda condicionado a conocer los checks obligatorios de `main` y a separar correctamente las pruebas locales de los despliegues remotos.
