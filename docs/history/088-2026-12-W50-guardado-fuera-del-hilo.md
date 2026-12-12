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
