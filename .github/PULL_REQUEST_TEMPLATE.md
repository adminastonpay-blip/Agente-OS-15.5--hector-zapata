## ASTON Stage 0 — revisión obligatoria

### Alcance y seguridad
- [ ] Este cambio es aditivo y no altera contratos existentes sin migración aprobada.
- [ ] No modifica ni despliega producción, Workers, D1 productivo, bindings, secrets, queues ni R2.
- [ ] No contiene secretos, claves privadas, tokens ni datos reales de tenants.
- [ ] No activa consumidores, remediación automática ni rutas de ejecución.

### Evidencia
- [ ] CI ejecutado desde esta rama; se enlazan los runs y jobs completos.
- [ ] Recovery Journal: persistencia, lectura, reinicio, idempotencia y aislamiento tenant probados en entorno identificado.
- [ ] Identidad: token autenticado de tenant-A no puede leer, firmar, ejecutar ni recuperar recursos de tenant-B.
- [ ] Criptografía: perfil y algoritmo explícitos; verificación independiente; firmas alteradas/expiradas y downgrade rechazados.
- [ ] Se distinguen pruebas unitarias, SQLite local, Worker local, staging desplegado y producción.

### Revisión y decisión
- [ ] CODEOWNERS revisado y aprobación requerida por política de repositorio.
- [ ] Checks obligatorios verificados en Branch Protection / Rulesets (no basta con que el workflow exista).
- [ ] Riesgos, bloqueos y limitaciones documentados.
- [ ] La PR permanece Draft hasta autorización expresa de merge.

**No marcar como producción-ready por tener CI verde.**
