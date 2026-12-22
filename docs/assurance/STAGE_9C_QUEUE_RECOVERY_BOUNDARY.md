# Etapa 9C — límite de integración de colas y Recovery

Estado: **BLOQUEADO PARA ACTIVACIÓN / SIN CAMBIOS DE RUNTIME**.

## Hallazgos confirmados en `main`

1. `wrangler.toml` declara el productor `ETL_QUEUE` para `aston-global-queue`, pero no declara `[[queues.consumers]]`. La existencia del productor no demuestra que haya consumo configurado.
2. El `queue()` del Worker principal está conectado a `handleETLQueue` (`src/etl.ts`). Ese handler requiere D1 y Vectorize, y valida tenant y actor antes de procesar. El binding de Vectorize está comentado/no configurado en la configuración revisada.
3. `src/queue/consumer.ts` y `consumeMissions` no están conectados al `queue()` del Worker principal. Ese helper envía a `/assign-mission`, mientras que el Durable Object Supervisor revisado solo acepta `POST /plan`. Por tanto, sus pruebas unitarias simuladas no acreditan una integración real con Supervisor.
4. Recovery es un flujo separado mediante `RECOVERY_WORKFLOW`. `RecoveryWorkflow` verifica el JWT Ed25519, vincula el hash de la misión, consume el JTI anti-replay y requiere `JOURNAL` para persistencia. El contrato del emisor indica que el emisor/KMS y la provisión de clave aún deben establecerse; el binding JOURNAL tampoco está configurado en la configuración productiva revisada.
5. La ruta ETL actualmente envía contenido, tenant, actor y timestamp. No emite por sí sola el contrato firmado `MissionParams` requerido por Recovery. No se debe convertir tenant/actor del payload en identidad autenticada ni usar ETL como atajo para ejecutar misiones.

## Protección incorporada por esta PR

- Añade pruebas de contrato estáticas para impedir que CI confunda el productor ETL, el helper de misiones no conectado y el Recovery Workflow.
- Verifica que no se habilite accidentalmente un consumidor productivo mediante Wrangler.
- No cambia rutas, lógica runtime, colas, bindings, secretos, D1, R2, Vectorize ni despliegues.

## Criterios pendientes para cerrar 9C

- Definir un contrato de mensaje de Recovery con identidad derivada de emisor confiable y token firmado de alcance limitado.
- Implementar/probar el emisor con KMS/HSM y provisión out-of-band de clave pública.
- Enrutar únicamente mediante el binding de Workflow con validación de payload, hash y anti-replay.
- Probar en un entorno aislado: entrega, duplicados, reintentos, expiración, DLQ y recuperación tras reinicio.
- Verificar D1, Vectorize y JOURNAL en staging aislado antes de habilitar consumo.
- Mantener aprobación humana y remediación automática deshabilitada.

**No se habilita ni despliega ningún consumidor.** La factura/bloqueo de R2 queda fuera de alcance; mientras JOURNAL no esté disponible, Recovery no puede declararse operativo de extremo a extremo.
