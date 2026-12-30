# ASTON OS 15.5 — Registro de riesgos residuales para INCIBE

- **Estado:** registro inicial basado en evidencia disponible al 2026-12-30; requiere validación y asignación por ingeniería.
- **Propósito:** hacer visibles las limitaciones y convertirlas en acciones verificables antes de la presentación.
- **Criterio:** un riesgo no se cierra por documentarlo. Cierre exige evidencia de la acción correctiva y revisión del alcance.
- **Responsables:** no se inventan nombres. Cuando no hay responsable confirmado, se indica **TBD — asignar responsable de ingeniería**.

## 1. Registro priorizado

| ID | Riesgo / brecha | Impacto para INCIBE | Control o evidencia actual | Acción de cierre verificable | Responsable | Estado |
|---|---|---|---|---|---|---|
| R-01 | Falta ensayo de demo por un segundo operador independiente del autor | La reproducibilidad sin asistencia no está demostrada | Runbook #409; Issue #411 abierta y sin asignar | Asignar ingeniero; ejecutar runbook sin guía verbal; adjuntar run ID, SHA, duración, comandos, incidencias y resultado PASS / PASS WITH FINDINGS / FAIL | TBD — asignar ingeniero | Abierto / P0 |
| R-02 | RecoveryWorkflow no está verificado en producción | No se puede afirmar equivalencia de staging y producción | Dos ejecuciones de cinco controles en D1 staging | Mantener claim limitado a staging; cualquier validación productiva requiere plan, autorización, entorno y evidencia separados | TBD — responsable de plataforma | Abierto / P0 |
| R-03 | La interrupción es lógica controlada, no crash abrupto | No demuestra resiliencia ante terminación real de runtime/host | Sentinel posterior a commit y recuperación desde invocación nueva | Mantener limitación en guion; diseñar prueba separada y segura si el alcance de evaluación la requiere | TBD — responsable RecoveryWorkflow | Abierto / P1 |
| R-04 | El fallo D1 es inyectado, no indisponibilidad real del proveedor | No demuestra respuesta a outage real ni continuidad del servicio | Prueba fail-closed con fallo D1 inyectado y sin fallback R2 | Declarar el alcance; definir prueba de proveedor sólo con autorización y entorno controlado | TBD — responsable de plataforma | Abierto / P1 |
| R-05 | Evidencia histórica AUPC, Durable Execution Engine, procedencia y observabilidad no está toda revalidada en el SHA candidato actual | Puede inducir a presentar pruebas antiguas como estado actual | PRs y suites históricas identificadas en la matriz | Resolver enlaces exactos de commit/run/artefactos; repetir las pruebas críticas en SHA candidato cuando sea viable | TBD — responsable QA/seguridad | Abierto / P0 |
| R-06 | El expediente aún tiene enlaces/artefactos por completar y redactar | El evaluador puede no reproducir o verificar cada afirmación | Matriz de evidencia y runbook en main | Completar enlaces primarios, logs/capturas redactados, hash/retención y relación slide → claim → control → prueba | TBD — responsable del expediente | Abierto / P0 |
| R-07 | Los riesgos no tienen aún responsable nominal ni fecha comprometida | No hay accountability ni seguimiento de remediación | Registro inicial; Issue #411 sin asignar | Confirmar owner y fecha objetivo por riesgo; registrar cambios y evidencia de cierre | TBD — responsable del proyecto | Abierto / P0 |
| R-08 | No existe evaluación independiente de seguridad ni certificación INCIBE acreditada por este expediente | Se podría sobrestimar la madurez o el aval externo | Matriz y runbook declaran expresamente esta limitación | Mantener la declaración de no certificación; solicitar evaluación formal sólo mediante proceso externo definido | TBD — dirección / seguridad | Abierto / P1 |
| R-09 | Los claims de PQC, ML-DSA-65, ciclo de vida de claves y KMS/HSM productivo requieren inventario y prueba operativa más completos | Riesgo de sobreafirmar confianza criptográfica y preparación poscuántica | Hitos AUPC y tests/contratos históricos; matriz marca E2E y operación como no acreditados | Inventariar algoritmos realmente activos, perfiles, signer, custody, rotación/revocación y tests; separar diseño, contrato, CI y operación | TBD — responsable criptografía | Abierto / P1 |
| R-10 | SLSA L3 no está demostrado para el estado actual | Claim de supply-chain assurance podría exceder la evidencia | PR #289 y caracterización histórica 13/13 + suite 50/50 | Verificar requisitos, builder, aislamiento, provenance y verificación sobre el SHA candidato; no usar L3 hasta cerrar | TBD — responsable supply chain | Abierto / P1 |
| R-11 | Ejecución de efectos externos reales no está demostrada en el alcance documentado | La demo podría confundirse con control de una acción real | Baseline técnico advierte que la ruta revisada era simulada | Presentar sólo escenario sintético y separar decisión gobernada de efecto externo; no afirmar ejecución real | TBD — responsable arquitectura | Abierto / P1 |
| R-12 | El mapa de arquitectura es parcial y no constituye threat model formal | Puede omitir activos, rutas o dependencias relevantes | Mapa de arquitectura acotado a demo RecoveryWorkflow | Ingeniería debe validar activos, actores, fronteras, dependencias, superficies y mitigaciones antes de convertirlo en threat model | TBD — responsable seguridad | Abierto / P1 |

## 2. Escala de prioridad

- **P0 — Bloquea la calidad del expediente:** afecta reproducibilidad, trazabilidad, exactitud de claims o accountability antes de presentar.
- **P1 — Limitación material que debe declararse:** no necesariamente impide una demo acotada, pero limita la madurez que se puede afirmar.
- **P2 — Mejora posterior:** no se asigna en este registro inicial; agregar sólo cuando exista una brecha concreta y evidencia.

La prioridad no es una puntuación de probabilidad ni severidad cuantitativa. No se inventan valores de riesgo sin un taller de threat modeling y criterios aprobados.

## 3. Condiciones mínimas antes de presentar

1. Congelar un SHA candidato de `main` y ejecutar de nuevo la demo RecoveryWorkflow sobre ese SHA si difiere del SHA de referencia.
2. Obtener un ensayo independiente por segundo operador o declarar claramente que sigue pendiente.
3. Asegurar que cada afirmación de la presentación apunta a una fila de la matriz, un commit y una ejecución verificable.
4. Adjuntar logs y capturas redactados; no incluir tokens, secretos, datos personales ni payloads sensibles.
5. Mostrar de forma explícita staging vs. producción, interrupción lógica vs. crash real, fallo inyectado vs. outage real y CI histórico vs. evidencia actual.
6. Asignar responsables y fechas a los riesgos P0; no presentar TBD como accountability resuelta.
7. Mantener fuera de la presentación claims no acreditados: certificación INCIBE, evaluación independiente, producción completa, PQC end-to-end, SLSA L3 y efectos externos reales.

## 4. Criterio de cierre del registro

Un riesgo sólo puede pasar a **Cerrado** cuando:
- existe una acción correctiva o una aceptación formal documentada;
- la evidencia está vinculada al SHA/versión pertinente;
- se ha comprobado que la mitigación no rompe controles existentes;
- la limitación residual está descrita, si no puede eliminarse.

El ensayo independiente (R-01) requiere evidencia de una persona distinta del autor. La existencia del Issue #411 o del runbook no cierra ese riesgo.

## 5. Referencias

- [Matriz de evidencia INCIBE](./ASTON_INCIBE_EVIDENCE_MATRIX.md).
- [Runbook de demo RecoveryWorkflow](./ASTON_INCIBE_RECOVERY_DEMO_RUNBOOK.md).
- [Issue #411 — Ensayo independiente](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/issues/411).
- [Run #52659163191 — repetición confirmatoria staging](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52659163191).
- [Run #52478804363 — aprobación humana](https://github.com/adminastonpay-blip/Agente-OS-15.5--hector-zapata/actions/runs/52478804363).
