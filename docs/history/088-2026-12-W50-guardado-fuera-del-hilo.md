# 088 · Guardado al soltar: el commit grande se construye fuera del hilo (2026-12-12)

Rama: `task/guardado-rapido` (sobre `759ef7bf`). Evidencia del momento, no estado actual.

## Autorización y alcance

- Persistencia protegida (regla 5). Autorización del usuario en la sesión, literal: «Hay que mejorar eso, no se como lo haras, pero hazlo», sobre la nota 19 de [render-estado](../render-estado.md) (guardado al soltar con 10k objetos).
- Cambia solo cómo se construye el cuerpo del commit de formato 2 en `src/lib/disk.ts` (`setCommit`) y `setState` deja de codificar el texto entero para decidir `keepalive`. No cambian el servidor, `save-guard.js`, el 409, `baseAt`, `commitId`/`retryOf`, el orden de envíos ni IndexedDB.

## Causa medida

Escena del banco 087 (10k trazados de 50 nodos): la sesión ocupa 24,7 MB de JSON. Tras escribir IndexedDB, `setCommit` escapaba ese texto dentro del cuerpo (`JSON.stringify(text)`), lo codificaba entero para saber si cabía en `keepalive` (`TextEncoder`) y lo pasaba a `fetch()` como string, que lo vuelve a codificar en el hilo principal.

Banco aislado en Chrome (página propia con servidor de prueba en 127.0.0.1:5199, no la app; mismo generador de escena; 3 repeticiones):

| Paso | Antes | Después |
|---|---|---|
| Construir y entregar el commit (hilo principal) | 295 / 364 / 342 ms | 12 / 12 / 11 ms (envío al worker) + 1 ms `fetch(Blob)` |
| Bytes recibidos por el servidor | 25.127.744 | 25.127.744 |

Coincide con lo atribuido en 087 a `IDBTransaction.oncomplete idb.ts` (305-359 ms): es la continuación de esa transacción, que llega hasta el `fetch`. Lo que queda en el hilo, medido en el mismo banco: `JSON.stringify` de la sesión 56-99 ms (el `persistDriver.ts` de 087) y el `put` de IndexedDB ~35 ms.

## Qué cambió

- `src/lib/commitBody.ts` y `commitBody.worker.ts`: el cuerpo es `head` + sesiones + `tail`, el mismo texto de antes. Con más de 200k caracteres de sesiones lo construye un worker y devuelve un Blob; por debajo, sin `Worker` (tests) o si el worker falla, responde con error o no contesta en 10 s, se construye aquí como antes.
- `src/lib/disk.ts`: `build` es asíncrono; la identidad de reintento se compara por partes (`head`, `keep` y textos de sesión) en vez de por el texto entero; `bytesBelow` decide `keepalive` sin codificar textos largos (exacto: igual que `TextEncoder`).
- Efecto conocido: un commit grande que coincide con el cierre de la página arranca su `fetch` tras la vuelta del worker; antes tampoco iba con `keepalive` (más de 60 KB) y el navegador lo abortaba igual. La copia de IndexedDB y el registro `pending` lo reenvían al volver.

## Evidencia

- `tests/commit-body.test.ts` (9): mismos bytes que la construcción anterior (con ` `, comillas, `ñ`), `keepalive` exacto en el límite con multibyte, Blob del worker igual al texto del hilo, commits pequeños sin worker, tres salidas de fallo del worker, reintento con el mismo `commitId` y `retryOf`. Los casos de reintento y de commit pequeño pasan igual contra el `disk.ts` de `main` (paridad).
- Suites protegidas de guardado: 16 archivos, 163 tests en verde.
- No medido: el banco e2e de 087 en la app (fase 3) por RAM (2,4 GB libres; esa fase ya colgó el navegador dos veces). La cifra es del banco aislado con el mismo cuerpo.
- Revisión adversarial independiente (Sonnet, solo lectura): «fusionable sí», sin críticos. Hallazgos corregidos: (1) si el texto de respaldo lanzaba (cadena demasiado larga) la promesa quedaba sin resolver y colgaba la cadena de commits: ahora rechaza y la cadena sigue, con test; (2) tras esperar al worker se vuelven a preguntar el candado y el conflicto antes del `fetch`. Nota (3), igual que en `main`: si construir el cuerpo falla tras el `diff`, no se marca `markUnconfirmed`.

## Parte 2: IndexedDB en el worker y texto reutilizado por objeto

Autorización del usuario, literal: «Sí, ambas», tras medir opciones. Investigación previa: tldraw guarda por registro (Context7); web.dev desaconseja un único registro grande de IndexedDB porque su clon estructurado ocurre en el hilo principal.

- `src/store/jsonCache.ts`: el texto JSON de cada objeto plano o array se guarda por identidad (el store no muta en el sitio: revisión de un subagente sobre `src/engine` y `src/store`, ningún caso, confianza ~85-90 %). Mover una forma entre 10k serializa esa forma y lo que tiene encima. Igual byte a byte a `JSON.stringify`, `toJSON(key)` incluido (2000 estructuras aleatorias); la pasada completa de 30 s compara y, si algo se mutó en el sitio, avisa y vacía la caché.
- `src/lib/idb.ts`: toda escritura de formato 2 pasa por `writeV2`, una cola en orden de llamada. Las de más de 200k caracteres las hace el worker (`save.worker.ts`, núcleo `saveWorkerCore.ts`) en la misma base y en una transacción; sin worker, si se cae o no contesta en 15 s, la misma escritura se hace aquí; un error de IndexedDB sigue siendo un guardado fallido. El worker cierra su conexión ante `versionchange` (un borrado nunca queda bloqueado por él) y el borrado espera la cola.
- El worker guarda los textos de sesión que escribió; el cuerpo del commit al disco los nombra en vez de volver a copiarlos. El texto cruza al worker una sola vez.

Banco en Chrome con los módulos reales empaquetados (rolldown), misma escena, 5 repeticiones, hilo principal por guardado:

| | `main` | Esta rama |
|---|---|---|
| Hilo principal (serializar, IndexedDB, envío) | 393-416 ms | 50-58 ms |
| Tarea más larga | 261-282 ms | 50-57 ms |
| Bytes en el servidor | 25.127.743 | 25.127.743 |

Lo que queda (~40 ms) es aplanar el texto y compararlo con el anterior, más ~11 ms de copia al worker. Bajar de ahí exige trocear el formato guardado (cambio de formato y migración): no hecho. El banco no incluye el `diff` de Library ni la comparación con lo confirmado por el disco (`sendCommit`), que siguen en el hilo.

Evidencia: `tests/save-worker.test.ts` (7, `idb.ts` real sobre `fake-indexeddb` con el núcleo real del worker), `tests/json-cache.test.ts` (5), `tests/commit-body.test.ts` adaptado; suites protegidas en verde. No medido en la app (banco e2e de 087) por RAM. No hecho: congelar el estado en los tests para que una mutación en sitio falle al momento.

### Revisión de la parte 2 y arreglos

Revisión adversarial independiente (Sonnet, solo lectura, fuzz propio de `cachedJson`): «fusionable no» hasta arreglar A y B; orden, atomicidad, borrado y equivalencia de `cachedJson` confirmados. Arreglos (`d7ac9380`), cada uno con test:

- **A (alto):** al ocultarse o cerrarse la página, una escritura grande quedaba en el worker, que muere con ella. Ahora, con la página oculta o en `pagehide`, el commit con su `pending` se escribe aquí y en el acto; el worker se termina (su escritura anterior se aborta o ya terminó) y las escrituras anteriores en cola se saltan, porque ese commit las contiene (se compara con el último commit completado).
- **B (medio-alto):** un error de IndexedDB en el worker hacía fallar siempre los guardados grandes. Ahora se rehace aquí y los siguientes se quedan aquí hasta recargar.
- **C (medio-bajo):** textos de sesión viejos retenidos en el worker; se sueltan cuando esa sesión se escribe o se borra aquí, y al borrar los datos.
- **D (bajo):** un `toJSON` que devuelve una fecha se aplicaba dos veces; ahora una, como `JSON.stringify`.
- **E (bajo, aceptado):** si algo violara la inmutabilidad del store, una sesión nueva heredaría el texto viejo de un hijo mutado hasta la pasada de 30 s, que lo detecta y corrige.

Segunda vuelta de la misma revisión, sobre `d7ac9380`: «fusionable sí», A-D resueltos y bfcache correcto. Dos reservas, corregidas en `60ceb536` con tests que fallan sin el arreglo:

- Una escritura grande que ya estaba en el worker al ocultarse o cerrarse la página, sin un commit nuevo detrás: ahora `pageLeaving` termina el worker y esa escritura se rehace aquí en el acto.
- Un commit viejo saltado por el escrito al ocultarse ya no se marca como escrito ni se envía al disco después del nuevo; devuelve el último resultado del disco y, si el nuevo falla, falla con él.
- Aceptado: una pestaña que nace oculta guarda en el hilo principal mientras siga oculta (solo rendimiento).

## Auditoría KISS/YAGNI (dos Opus independientes, cruzadas)

Autorización: «Haz todo y que quede bien». Coincidieron en siete puntos; se aplicó todo lo coincidente y lo validado de cada uno, en `8cfd982a`, `bb3cbcab` y `6f4d8ee8`:

- Fuera la ruta Blob del estado entero (`blob()`, `StateBody`) y la agrupación de `setState`, sin consumidor en producción: `setState` es un PUT simple, una vez por carga.
- Una sola caché de texto: `jsonCache`; `persistJson` ya no guarda la suya (`kept`). Una sesión de menos de 256 caracteres se serializa cada vez (coste trivial).
- La parte global se serializa una vez por guardado; el texto entero solo cuando se pide `text()` (revertir al disco, tests).
- Fuera `commitChain`: `setCommit` ya va en serie dentro de `sendChain`. El bloque «envío sin confirmar» es una función.
- Una bandera de `pagehide` (`pageUnloading`, en `saveWorker.ts`), una función de escritura y otra de textos retenidos para los dos hilos, nombres de la base compartidos; `commitBody.ts` se repartió entre `saveWorker.ts` y `disk.ts`; sin respuesta `missing`.
- Riesgo de mismo origen (la caché por objeto): al ocultarse la página, si hubo textos reutilizados, se verifica el último estado con una pasada completa y se vuelve a guardar si alguno estaba mal (`flushOnHide`, test que falla sin el arreglo). Memoria medida con la escena de 10k (Node 22): el diseño anterior retenía 25 MB; `jsonCache`, 67-68 MB estables tras 120 arrastres, sin crecer. Un tope a los niveles intermedios no la baja (67 MB): no se añadió.
- Un guardado viejo saltado por el commit del cierre devuelve `browser-only`, no el resultado de otro envío.
- Rechazado: quitar `onversionchange` del worker. Hay escenario: otra pestaña que toma el cerrojo y borra los datos quedaría bloqueada por esa conexión.
- Revisión adversarial (Sonnet) de la auditoría: «fusionable sí». Sus reservas, corregidas con test: un guardado viejo que informa tarde «solo navegador» ya no cambia el indicador de uno nuevo confirmado en el disco; ocultar la página sin hallazgos ya no fuerza una pasada completa en el siguiente guardado; comentario huérfano en `disk.ts`. Aceptado: con un guardado pendiente al cerrar, ese guardado es pasada completa (~70 ms con la página oculta).

## Medición en la app y fusión

Banco e2e de 087 (`tests-e2e/vector-scale-performance.spec.ts`, `VECTOR_PERF_PHASES=3 VECTOR_PERF_TRACE=0`, Chrome con cabeza, sandbox vacío, 3 repeticiones por lado; lo ejecutó un Haiku con pasos cerrados). Al soltar el objeto, `main` (`759ef7bf`) → rama (`5f4ccd50`):

- Tiempo bloqueado: 508 / 489 / 484 ms → 0 / 0 / 0 ms. Hueco máximo: 615,6 / 600,3 / 589,1 ms → 51,9 / 56,5 / 89,7 ms.
- Causa en `main`, según los Long Animation Frames: `IDBTransaction.oncomplete` (`idb.ts`) e `IdleRequestCallback` (`persistDriver.ts`). En la rama no queda script largo al soltar (en una repetición, un evento de React de 49 ms).
- Durante el arrastre no cambia (el guardado espera al final del gesto). Una repetición de la rama tuvo un hueco de 378 ms a mitad del arrastre, sin relación con el guardado y sin investigar.

Fusionado en `main` el 2026-12-12 (`c643bfb9`, árbol idéntico a `5f4ccd50`, que pasó `npm test`: 5.969 tests). Pendiente posible: trocear el formato guardado para quitar los ~40 ms de aplanar y comparar (exige migración y aprobación).

