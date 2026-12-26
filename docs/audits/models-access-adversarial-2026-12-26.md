# Models & Access, oleadas 1 y 2 — revisión adversarial (2026-12-26)

## Alcance y reglas

Revisión de `task/wave2-subscriptions` en `c2807e7c` y correcciones en la rama separada `task/access-adversarial`. Sin merge, sin datos reales y sin modificar las ramas de trabajo anteriores. Sandbox únicamente; navegador y servidor detenidos al acabar la exploración.

El usuario autorizó una exploración live con `z-ai/glm-5.3`, razonamiento `high` (no Flash) y un máximo de **$0,25**. No se autorizaron otros cargos ni generaciones de imagen/vídeo.

## Base y adversariales

La base obtuvo **59/59 tests** en seis suites de acceso/cuentas. Se añadió `tests/accessAdversarial.test.ts` con cinco ataques. La primera ejecución encontró tres fallos reales y dos controles que ya resistían:

| Caso | Resultado inicial | Corrección en `task/access-adversarial` |
| --- | --- | --- |
| `freeOnly` activo, catálogo listo pero sin modelos gratuitos | El modelo de pago seguía seleccionado | `repickAgentModel()` limpia el modelo cuando no hay alternativa gratuita; no lo borra si el catálogo falló |
| Allowlist de herramientas vacía o sin nombres válidos | `evil_shell_exec` era aceptado | Toda llamada exige `allowed.has(name)`; ya no se permite por ausencia de allowlist |
| Dos respuestas en el mismo milisegundo | Repetían `tool_call_id` | Secuencia por proceso independiente del índice dentro de cada respuesta |
| Gateway A lenta, cambio a B, B termina primero | La respuesta A no sobrescribió B | La guarda de clave activa resistió; se conserva como regresión |
| Fallback SSE de `openrouter/free` a modelo de pago | Se rechazó antes de emitir contenido | La defensa existente resistió; no es una garantía retroactiva sobre el cargo del proveedor |

Tras las correcciones: **64/64 tests relevantes** y **22/22 checks**.

## Exploración live: qué ocurrió y qué no está probado

El catálogo público de OpenRouter confirmó `z-ai/glm-5.3` con herramientas y `reasoning_effort`, a **$0,45/M tokens de entrada y $2/M de salida**. También existe una variante `:free`, no utilizada.

- **OpenRouter:** la sesión del sandbox no tenía una clave sincronizada. `Continue with OpenRouter` llevó a la página externa de registro/inicio de sesión. No se creó una cuenta ni se autorizó OAuth sin el usuario presente.
- **Codex:** la detección mostró la sesión como disponible. Al pedir una lectura inofensiva con `find_models`, el control presupuestario detuvo el turno antes de llamar al CLI: `price unknown`, límite $25 con $25 restantes, y exigía `Continue once`. Se canceló porque la autorización de gasto era específica de GLM, no de Codex.
- **Gasto real:** **$0,00 de $0,25**. No hubo inferencia GLM ni inferencia Codex, y no se afirma que herramientas o visión funcionen con proveedores reales.

## Infraestructura de la suite completa

La primera ejecución usó `node_modules` enlazado al worktree anterior y no fue una medición válida del código: Vite produjo `Denied ID` para `lcms-wasm` fuera de la raíz, con 194 archivos fallidos por carga. Se reemplazó ese enlace por una copia local de dependencias sin modificar el original. La comprobación posterior de `writer-lock` + adversariales obtuvo **11/11**.

La segunda suite completa, con dependencias locales y dos workers, se registra abajo.

## Resultado de las suites completas

- **Ejecución válida 1:** 956 archivos aprobados, 5 omitidos; 6.873 tests aprobados y un solo fallo: la regla estática de iconos detectó `Sparkles` en `ProvidersTab.tsx`.
- Se sustituyó por `WandSparkles`, sin cambiar el significado del bloque `Start free`. El caso afectado, los tests de acceso y los 22 checks volvieron a pasar (**34/34** en la pasada focalizada).
- **Ejecución final sobre ese árbol:** **957/957 archivos ejecutados aprobados; 6.874 tests aprobados**. Cinco archivos omitidos, cinco tests omitidos y cinco fallos esperados; ningún fallo inesperado.

No se hizo merge. Navegador y `dev:sandbox` quedaron detenidos.
