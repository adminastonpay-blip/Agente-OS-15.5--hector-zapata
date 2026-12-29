# ASTON OMEGA + ASTON Q-Lock Sovereign — Hoja de Ruta Maestra

**Estado:** documento de planificación y control; no autoriza despliegues, cambios productivos, fusiones ni activación de servicios.  
**Base:** ASTON OS 15.5.  
**Dirección:** evolución acumulativa hacia ASTON OMEGA, integrada con ASTON Q-Lock Sovereign.

## Principios no negociables

1. Un solo repositorio y una sola línea evolutiva: ASTON OS 15.5 → ASTON OMEGA.
2. Preservar código funcional y contratos existentes; cambios aditivos, compatibles y revisables.
3. Ramas aisladas y PRs en borrador. No fusionar sin autorización humana expresa y evidencia aprobada por O1 cuando O1 esté operativo.
4. No iniciar etapas posteriores antes de satisfacer los gates de la etapa anterior.
5. No desplegar, cambiar bindings/secrets, aplicar migraciones productivas, activar colas ni tocar R2 sin autorización específica.
6. CI verde, pruebas locales y simulaciones no equivalen a integración real ni a producción.
7. Fallo cerrado: ante identidad, firma, licencia, persistencia o evidencia no verificable, el resultado debe ser DENY/INDETERMINATE, nunca VALID por defecto.
8. Q-Lock protege identidad, licenciamiento y propiedad intelectual; la titularidad legal y las patentes requieren revisión profesional independiente.

## Secuencia de cinco etapas

| Etapa | Hito | Sistemas | Gate de salida |
|---|---|---|---|
| 0 | Cierre de Fundación | ASTON OS 15.5 | Main gobernado; identidad y claves saneadas; cadena ML-DSA-65 extremo a extremo verificada; regresiones críticas estables; recuperación probada sin pérdida. |
| 1 | Auto-Verificación e IP | O1 + Q0–Q1 | Auditor independiente ejecuta invariantes y pruebas adversariales reproducibles; manifiesto/certificado por release; matriz IP/amenazas y raíz criptográfica documentadas y verificadas. |
| 2 | Núcleo de Confianza y Control | O2–O4 + Q2–Q5 | Cada operación sensible porta autorización, identidad/licencia, política, integridad y recibo verificable hasta el resultado. |
| 3 | Resiliencia, PQC y Defensa | O5–O7 + Q6 | Ejecución durable y recuperación; defensa adversarial; agilidad criptográfica probada; continuidad offline y revocación no destructiva. |
| 4 | Escala Global y Comercial | O8–O12 + Q7 | Interoperabilidad multi-cloud/on-prem, inteligencia y cumplimiento continuos, SDK/API licenciable y Command Center con controles demostrables. |

## Etapa 0 — Cierre de Fundación (prioridad operativa actual)

### Workstreams y criterios de aceptación

**0.1 Gobierno de repositorio**
- Habilitar protección de `main`, required checks y revisión obligatoria antes de permitir fusiones.
- Verificar cobertura efectiva de CODEOWNERS y permisos de administración.
- Confirmar que auto-merge no pueda eludir aprobación humana.
- Evidencia: configuración consultable, prueba de rechazo de push/merge no autorizado y registro de aprobación.
- No modificar la visibilidad del repositorio como parte de esta tarea.

**0.2 Identidad y autorización**
- Revisar separación entre credenciales de API, identidad de sensores, identidad de agentes y claves de firma.
- Mantener separación de roles y denegación por defecto.
- Ejecutar regresiones de Control Gate, SafetyInterlock, AUPC, aislamiento por tenant y límites de emisor.
- Evidencia: pruebas negativas y positivas, claims autenticados y trazabilidad de decisiones.

**0.3 Migración poscuántica**
- Inventariar cada productor, serializador, almacén, verificador y consumidor de certificados/recibos de decisión.
- Definir perfil de protocolo y versionado explícito; no permitir downgrade silencioso ni fallback implícito a Ed25519.
- Completar ML-DSA-65 en la cadena que corresponda a firmas. ML-KEM-768 es encapsulación/intercambio de claves y SLH-DSA es una alternativa de firma basada en hash: no son sustitutos directos de ML-DSA.
- Verificar interoperabilidad, rechazo de algoritmo no permitido, firmas alteradas, claves revocadas, certificados expirados y versiones desconocidas.
- Evidencia: pruebas extremo a extremo entre emisor y verificador, vectores conocidos, artefactos reproducibles y perfil criptográfico aprobado.
- No declarar cierre PQC por tests unitarios aislados ni por presencia de bibliotecas.

**0.4 Persistencia y recuperación**
- Completar el contrato D1 del Recovery JOURNAL en entorno de ensayo aislado.
- Probar persistencia, idempotencia, conflicto, aislamiento tenant, integridad y fail-closed.
- Después, probar el Workflow real con D1 en un Worker de ensayo separado, con configuración/bindings aislados y autorización específica antes de crear o desplegar recursos.
- No aplicar migration 0004 en D1 productivo ni activar dependencias R2 en esta etapa sin autorización adicional.

**0.5 Supply chain y release**
- Verificar SBOM, checksums, provenance, firma, verificación independiente y relación entre digest del artefacto y Worker desplegado.
- No declarar SLSA L3 sin satisfacer sus requisitos de aislamiento y evidencia; el nivel demostrado debe describirse con precisión.
- Crear un procedimiento de release/rollback ensayado antes de cualquier activación.

### Definition of Done de Etapa 0
- [ ] Protección efectiva de main y required checks demostrados.
- [ ] Ningún camino de auto-merge no autorizado.
- [ ] Control Gate, SafetyInterlock, AUPC, identidad y aislamiento tenant con regresiones aprobadas.
- [ ] Perfil ML-DSA-65 aplicado en la cadena de firma pertinente y verificado extremo a extremo, sin downgrade silencioso.
- [ ] Recovery JOURNAL y Workflow verificados en entorno aislado; límites productivos documentados.
- [ ] Supply chain y digest→release/deployment demostrados al nivel declarado.
- [ ] Observabilidad y alertas operativas verificadas.
- [ ] Informe de evidencias, riesgos residuales y rollback aprobado.

## Etapa 1 — Backlog de O1 + Q0/Q1 (diseño ahora; ejecución después del gate Etapa 0)

### O1 — Formal Assurance Engine
1. Definir modelo de amenazas, activos, fronteras de confianza e invariantes por subsistema.
2. Crear catálogo versionado de invariantes: identidad, autorización, tenant isolation, criptografía, persistencia, recuperación, provenance y fail-closed.
3. Crear harness reproducible que ejecute pruebas unitarias, integración, propiedades, fuzzing y escenarios adversariales.
4. Separar el motor auditor de los componentes auditados: credenciales, proceso y evidencia independientes; evitar que ASTON se certifique a sí mismo sin verificación externa.
5. Generar informe firmado por versión con commit, digest, entorno, perfiles criptográficos, suites ejecutadas, resultados, excepciones y riesgos.
6. Emitir estados PASS / FAIL / INDETERMINATE; un resultado INDETERMINATE nunca debe convertirse en PASS.
7. Incorporar pruebas de manipulación del informe, replay, inputs malformados, fallos de dependencias y datos cross-tenant.
8. Establecer revisión humana y verificación independiente antes de que O1 pueda bloquear o aprobar fusiones.

**Criterios de cierre O1:** invariantes trazables a requisitos; harness reproducible; pruebas adversariales automatizadas; resultados firmados y verificables independientemente; no falsos PASS ante ausencia de evidencia; certificado de garantía por release con limitaciones explícitas.

### Q0 — Matriz de IP, arquitectura y amenazas
1. Inventariar módulos, interfaces, contratos, dependencias, autores/contribuciones y procedencia de código.
2. Documentar diagramas de arquitectura, flujos de datos, fronteras de seguridad y protocolos.
3. Registrar conceptos potencialmente patentables como hipótesis técnicas, sin afirmar patentabilidad ni titularidad legal automática.
4. Mantener decision log, versiones, hashes y timestamps confiables para cada disclosure técnico.
5. Preparar inventario de secretos comerciales, controles de acceso y política de divulgación.
6. Someter titularidad, cesiones de derechos, licencias de terceros y estrategia de patentes a asesoría legal especializada.

**Criterios de cierre Q0:** dossier técnico versionado, inventario de procedencia/licencias, matriz de amenazas y registro fechado de decisiones; revisión legal pendiente claramente identificada donde corresponda.

### Q1 — Raíz Criptográfica Soberana
1. Definir jerarquía de raíces, emisores, identidades, claves de firma y claves de encapsulación.
2. Separar funciones, tenants, entornos y operadores; documentar ceremonias de creación, rotación, revocación y recuperación.
3. Usar KMS/HSM real para claves privadas de producción; nunca almacenar claves privadas en código, variables no protegidas o artefactos.
4. Definir perfiles versionados: ML-DSA-65 para firmas PQC; ML-KEM-768 para establecimiento/encapsulación de claves; SLH-DSA como perfil alternativo de firma cuando corresponda; AES-256 para cifrado simétrico; SHA-384/512 para hashing según protocolo.
5. Definir codificación, domain separation, canonicalización, formatos de manifiesto y política de compatibilidad.
6. Probar rotación, revocación, compromiso de clave, recuperación, rollback seguro y rechazo de perfiles obsoletos.
7. Mantener algoritmos y parámetros explícitos por versión; prohibir negociación insegura y downgrade silencioso.

**Criterios de cierre Q1:** raíces y roles documentados; backend KMS/HSM operativo y probado; firma/verificación interoperables; rotación/revocación ensayadas; perfiles aprobados y evidencia verificable.

## Etapas 2–4 — Alcance reservado
No abrir implementación de O8–O12 ni comercialización Q7 hasta cerrar formalmente Etapas 0 y 1. Los diseños futuros deben preservar compatibilidad, seguridad multi-tenant, soberanía de datos, verificabilidad y operación multi-cloud sin introducir dependencias prematuras.

## Estado de evidencia conocido al iniciar esta hoja de ruta

- La rama `assurance/recovery-journal-d1-adapter` contiene implementación y pruebas del adaptador D1; no está fusionada ni desplegada.
- La base D1 `aston-d1-rehearsal` recibió la migración aditiva 0004 y superó pruebas SQL de inserción, idempotencia, no sobrescritura, aislamiento tenant y constraint de digest; los registros sintéticos fueron eliminados.
- GitHub Actions run `52414955675` terminó con éxito en sus tres jobs: contrato SQLite local del Recovery JOURNAL, regresiones de identidad/Recovery/tenant y regresiones criptográficas/provenance/observabilidad.
- Esas pruebas no demuestran todavía integración del Workflow real con un Worker desplegado y D1 aislado.
- La lectura de la API de GitHub al 28-12-2026 indicó `main` sin protección efectiva y sin required checks.
- No hay evidencia suficiente para afirmar ML-DSA-65 extremo a extremo en toda la cadena ni KMS/HSM productivo.
- R2 permanece fuera de alcance por decisión operativa; no reactivarlo ni modificar facturación.

## Control de cambios
Cada tarea debe tener: requisito, riesgo, archivos/recursos afectados, estrategia de compatibilidad, pruebas positivas/negativas, evidencia, rollback y autorización requerida. El estado solo puede avanzar con evidencia verificable. No se autoriza por este documento ninguna fusión, despliegue, migración productiva, cambio de configuración de cuenta ni activación de colas.
