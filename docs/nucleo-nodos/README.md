# Núcleo de nodos: diagnóstico y revisiones

Material de entrada del [ADR 0031](../decisions/0031-nucleo-de-nodos.md) (2026-11-18). Es evidencia del momento, no estado actual.

- [diag-desacople](diag-desacople.md): tabla de entradas y salidas por componente (Sonnet, solo lectura).
- [revision-desacople](revision-desacople.md): revisión independiente de esa tabla (GPT 6.2 Sol).
- [propuesta-nucleo-nodos](propuesta-nucleo-nodos.md): propuesta de núcleo de la sesión maestra.
- [revision-nucleo](revision-nucleo.md): revisión independiente de la propuesta (GPT 6.2 Sol).
- [revision-commits-nucleo](revision-commits-nucleo.md): revisión independiente de los 4 primeros commits (GPT 6.2 Sol, 2026-11-19).
- [adversarial-nucleo](adversarial-nucleo.md): tests adversariales tras las correcciones (GPT 6.2 Sol, 2026-11-19): 10 fallos reales en 24 ataques.
- [informe-neon](informe-neon.md): crítica y tests adversariales de Gemini 4 Neon (2026-11-19): 27 fallos reales en 32; causas de raíz.
- [blender-avisos](blender-avisos.md): cómo resuelve Blender 5.2.3 los avisos, los cables inválidos y los grupos, leído en su código (2026-11-19).
- [blender-grupos](blender-grupos.md): cómo resuelve Blender los grupos de nodos (interfaz con id estable, varias salidas, ejecución anidada, límites), leído en su código y cotejado (2026-11-21).
- [diseno-subnet](diseno-subnet.md): diseño del espacio como subnet, con decisiones ya tomadas, modelo, ciclo de vida de los puertos y criterios de aceptación (2026-11-21).
- [revision-neon-externa](revision-neon-externa.md): Gemini 4 Neon revisa el informe externo de la sesión (2026-11-19): doble gasto, escape de `deleteGeneration` y corrupción entre agentes en paralelo.
- [informe-neon-owner](informe-neon-owner.md): Neon ataca el historial por agente (2026-11-19): 20 fallos de dinero, borrado, Stop y recarga; propone un hilo por agente.
- [informe-neon-hilos](informe-neon-hilos.md): Neon ataca el hilo por agente (2026-11-19): 25 fallos de Stop global, feed, dinero, migración, núcleo, checks y rendimiento.
- [informe-neon-cierre](informe-neon-cierre.md): Neon ataca el cierre (2026-11-19): 14 fallos de Stop y aprobaciones, edición, migración, chat sin agente, cables, multi-chat y checks AST.
- [critica-grok-nucleo](critica-grok-nucleo.md): crítica dura de Grok (2026-11-19): doble cobro en planes, cable que cambia de imagen, memoria del agente borrado; descriptores y subnet.
- [revision-dry-kiss-sol](revision-dry-kiss-sol.md): revisión DRY y KISS de GPT 6.2 Sol (2026-11-19): 10 simplificaciones aplicadas.
- [auditoria-cierre](auditoria-cierre.md): auditorías de cierre de GPT 6.2 Sol y Neon sobre el transcript y el código (2026-11-19): qué bloqueaba la fusión.
- [prueba-haiku-final](prueba-haiku-final.md): prueba de usuario nuevo en el sandbox antes de fusionar (Haiku, 2026-11-19).
- [investigacion-agentes-suscripcion](investigacion-agentes-suscripcion.md): usar suscripciones (Claude, Codex, Cursor, Grok, Gemini) como agentes de la app por su CLI oficial (2026-11-19).
- [plan-accion-2026-12-16](plan-accion-2026-12-16.md): diagnóstico `065`→`091`, resultados Spikes 1–2, plan en 3 frentes (`propuesta-contratos-puertos` Parte 2, SQLite `P3`, desacoplo `nodecore`) y métricas observables (2026-12-16).
- [spike-note-6860b60e.patch](spike-note-6860b60e.patch): diff de referencia del Spike 2A (`6860b60e`, no fusionar tal cual; referencia para `ExtraNodeKinds` y `dataSchema`, 2026-12-16).
