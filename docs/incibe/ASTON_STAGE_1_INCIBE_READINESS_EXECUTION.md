# ASTON OS 15.5 — Etapa 1: Assurance Foundation y preparación INCIBE

- **Fecha de inicio:** 2026-12-29
- **Rama de trabajo:** `feat/stage1-incibe-assurance-foundation-20261229`
- **Estado:** iniciada; plan de ejecución y criterios de aceptación sujetos a revisión
- **Objetivo inmediato:** elevar la preparación operativa demostrable para una presentación técnica ante INCIBE.
- **Continuidad estratégica:** esta etapa es acumulativa dentro de ASTON OS 15.5 → ASTON OMEGA. No sustituye la arquitectura, no crea una plataforma paralela y no autoriza cambios productivos.

> Este documento organiza trabajo y evidencia. No declara cerrada la Etapa 0, no certifica ASTON, no acredita producción y no convierte diseños o pruebas simuladas en controles operativos.

## 1. Mandato y límites

1. Trabajar sobre el repositorio existente y mediante ramas aisladas y PR revisables.
2. No modificar `main` directamente.
3. No tocar `sos-db`, bases productivas, `wrangler.toml` productivo, secretos, bindings ni configuración de producción.
4. No desplegar Workers, crear recursos pagos ni ejecutar cambios remotos sin autorización específica.
5. No migrar a `aston-sovereign-core`, reemplazar Workers ni reestructurar el producto.
6. No eliminar, reiniciar ni degradar código o controles que ya funcionan.
7. Mantener el principio **INDETERMINATE antes que falso VALID** y el comportamiento fail-closed.
8. Cada resultado debe indicar commit, workflow/run, prueba exacta, entorno, resultado y limitaciones.
9. Distinguir siempre: **Diseñado / Implementado / CI-tested / Validado en staging / Verificado en producción / Evaluación independiente**.
10. Esta ventana de preparación INCIBE prioriza evidencia demostrable; no abre expansión de ASTON OMEGA ni nuevos subsistemas.

## 2. Estructura de la Etapa 1

La Etapa 1 se ejecuta en tres líneas conectadas. El orden evita adelantar afirmaciones de confianza criptográfica antes de disponer de assurance y trazabilidad.

### O1 — Formal Assurance Engine

**Propósito:** convertir las propiedades de seguridad de ASTON en invariantes verificables por release y evidencia que un evaluador externo pueda seguir.

Entregables:
- Catálogo versionado de invariantes y controles críticos.
- Matriz requisito → componente → prueba → evidencia → limitación.
- Perfil de release que identifique commit, artefactos, workflows y resultados.
- Pruebas negativas para autorización, tenant isolation, replay/idempotencia, integridad y fallos de persistencia.
- Exportación de un paquete de evidencia reproducible, sin secretos ni datos de clientes.

Criterio de aceptación:
- Cada invariante crítica tiene prueba automatizada identificada y resultado en un commit concreto.
- Los controles no probados o dependientes de proveedores están marcados como pendientes.
- Una evidencia antigua no se presenta como prueba del estado actual.

### Q0 — Threat Model, activos y propiedad intelectual

**Propósito:** demostrar que ASTON conoce qué protege, contra quién, en qué fronteras y qué componentes constituyen su IP, sin realizar afirmaciones legales no verificadas.

Entregables:
- Inventario de activos, datos, secretos, identidades y superficies de ataque.
- Mapa de actores, capacidades adversarias, fronteras de confianza y flujos de datos.
- Registro de riesgos con probabilidad/impacto, controles existentes, evidencia, brecha y responsable.
- Matriz de IP: componentes propios, dependencias de terceros, licencias, contribuciones y titularidad pendiente de documentación.
- Lista de preguntas para asesoría legal sobre chain of title, licencias, marca, patentes y divulgación.

Criterio de aceptación:
- Cada riesgo crítico tiene un control existente o una acción correctiva asignada.
- Ninguna hipótesis de patentabilidad, exclusividad o titularidad se declara como conclusión legal.
- La estrategia de IP existente se conserva como propuesta sujeta a revisión, sin publicar ni licenciar código.

### Q1 — Raíz criptográfica y confianza verificable

**Propósito:** establecer trazabilidad de identidades emisoras y claves sin alterar el modelo de confianza existente ni introducir degradaciones silenciosas.

Entregables:
- Inventario de perfiles criptográficos realmente implementados y de los que siguen siendo diseño.
- Contrato de identidad estable `issuer_id` y generaciones inmutables `key_id`.
- Matriz de ciclo de vida: enrollment, activation, rotation, retirement, revocation y compromise.
- Política de resolución histórica de confianza y semántica VALID / INVALID / INDETERMINATE.
- Pruebas de rechazo ante identidad desconocida, clave no confiable, revocación, tenant incorrecto, downgrade y falta de persistencia.
- Separación documentada entre firmas (p. ej. ML-DSA-65), encapsulación de claves (ML-KEM-768) y cifrado simétrico; no tratarlos como algoritmos intercambiables.

Criterio de aceptación:
- No se habilita emisión de confianza con identidad o clave no resuelta.
- No existe fallback silencioso a un algoritmo o clave efímera.
- Las claves privadas permanecen fuera del repositorio y de los registros.
- La preparación criptográfica se describe según la evidencia real, no como “PQC production-ready” sin verificación operacional.

## 3. Línea prioritaria de 14 días para INCIBE

La Etapa 1 debe producir resultados útiles para la presentación, sin esperar a completar el programa maestro de seis meses.

| Ventana | Trabajo prioritario | Evidencia de salida |
|---|---|---|
| Días 1–2 | Consolidar baseline de arquitectura, controles, pruebas y limitaciones desde el estado actual de `main`. | Matriz inicial con enlaces a código, tests y workflows; brechas etiquetadas. |
| Días 3–4 | Completar validación aislada de RecoveryWorkflow cuando la ejecución manual de staging esté disponible. | Run nuevo, logs de los cinco controles, prueba de cleanup y confirmación de entorno staging. |
| Días 5–7 | Construir el recorrido de demo reproducible y su guion técnico. | Pasos, entradas sintéticas, resultados esperados, captura/logs y procedimiento de repetición. |
| Días 8–10 | Completar threat model resumido, mapa de arquitectura y matriz de evidencia. | Paquete técnico revisable con limitaciones explícitas. |
| Días 11–12 | Consolidar IP/alcance, diferenciación, caso de uso y roadmap de remediación. | Resumen ejecutivo técnico-comercial sin claims no demostrados. |
| Días 13–14 | Ensayo, control de consistencia y congelamiento de versión de presentación. | Demo ensayada, índice de evidencias y lista final de pendientes. |

Las ventanas son objetivos de trabajo, no una garantía de cierre. Si una prueba no está disponible o falla, se registra como brecha; no se reemplaza por una afirmación.

## 4. Baseline documental conocido al inicio

Los documentos existentes que se deben reconciliar —no duplicar ni sustituir— incluyen:

- `docs/government/ASTON-GOVERNMENT-ASSURANCE-READINESS-v1.md`
- `docs/assurance/ASTON_SOVEREIGN_2030_TECHNICAL_TRACEABILITY_AUDIT.md`
- `docs/sovereign-assurance-layer/IP_STRATEGY.md`
- `docs/assurance/ASTON_Q0_5_SOVEREIGN_CRYPTOGRAPHIC_TRUST_FABRIC.md`
- `docs/governance/ASTON_GLOBAL_ASSURANCE_MASTER_PLAN_6_MONTHS.md`

Observaciones iniciales que deben mantenerse visibles:
- La documentación de readiness gubernamental es un baseline inicial, no una certificación ni una validación de despliegue actual.
- La auditoría de trazabilidad identifica que la ejecución de efectos externos reales no quedó demostrada en el alcance inspeccionado; no presentar una ejecución simulada como ejecución real.
- La estrategia IP define límites propuestos y condiciones de publicación; requiere revisión de titularidad/licencias antes de divulgar o licenciar.
- Q0.5 es un charter arquitectónico con gates; no prueba que el Trust Fabric esté desplegado u operativo.
- El plan maestro de seis meses continúa como referencia acumulativa; este plan de 14 días no lo reemplaza.

## 5. Registro inicial de gates y estado

| ID | Gate | Estado inicial | Evidencia requerida para cerrar |
|---|---|---|---|
| E1-O1-01 | Baseline de invariantes y pruebas | Pendiente de consolidación | Matriz trazable con commit y resultados actuales |
| E1-O1-02 | Paquete de evidencia de release | Pendiente | Artefactos y logs reproducibles, integridad y alcance |
| E1-Q0-01 | Threat model consolidado | Parcial/documentado | Activos, fronteras, adversarios, mitigaciones y riesgos residuales |
| E1-Q0-02 | IP y chain of title | Parcial/documentado | Inventario de contribuciones/licencias y revisión legal pendiente claramente identificada |
| E1-Q1-01 | Inventario criptográfico real | Pendiente de verificación | Algoritmos, perfiles, ubicaciones, dependencias y pruebas |
| E1-Q1-02 | Ciclo de vida de claves | Diseño existente; operación no acreditada | Eventos de lifecycle, autorización, auditoría y pruebas adversariales |
| E1-INCIBE-01 | Demo repetible | Pendiente | Guion ejecutable con datos sintéticos y evidencia |
| E1-INCIBE-02 | Expediente técnico | Parcial | Arquitectura, controles, resultados, límites y roadmap consistentes |

## 6. Reglas de medición de preparación INCIBE

El porcentaje de preparación se calcula por evidencia disponible, no por volumen de código ni por cantidad de documentos.

- **0% del criterio:** no existe artefacto o evidencia.
- **25%:** intención o diseño documentado.
- **50%:** implementación o procedimiento documentado, sin resultado reproducible suficiente.
- **75%:** prueba automatizada o demostración reproducible en entorno declarado, con límites.
- **100%:** evidencia completa, actual, revisable y vinculada a commit/versión; si requiere evaluación externa, se mantiene pendiente hasta obtenerla.

No se asignará el 70% global hasta calcular el avance ponderado de todos los criterios del expediente INCIBE y revisar sus dependencias. La meta de trabajo es alcanzar al menos 60% y apuntar a 70% demostrable en los próximos 14 días.

## 7. Primera acción técnica

La primera tarea de ejecución es generar el baseline O1: recorrer los workflows y tests existentes que cubren Control Gate, SafetyInterlock, AUPC, tenant isolation, RecoveryWorkflow, provenance/SLSA y verificación independiente; registrar para cada uno el último commit y run que efectivamente lo ejecutó. Los resultados históricos se etiquetarán como históricos hasta repetirse en el estado actual.

**No se modificará código de runtime en esta primera acción.** Las correcciones posteriores se abrirán en PRs pequeñas y aisladas, cada una con una prueba de regresión específica.

## 8. Definición de salida de Etapa 1

La Etapa 1 no se cierra por completar este documento. Se cierra cuando:
- O1 tiene invariantes críticas trazadas a pruebas y evidencia reproducible.
- Q0 tiene threat model y registro de IP/riesgos revisables.
- Q1 tiene inventario criptográfico y ciclo de vida de confianza con gates probados.
- El expediente INCIBE contiene una demo repetible, arquitectura, controles, limitaciones y roadmap.
- Los pendientes están priorizados y no se ocultan bajo un porcentaje agregado.

**Estado al iniciar:** Etapa 1 abierta. Etapa 0 no se declara cerrada. Producción no se declara completa.
