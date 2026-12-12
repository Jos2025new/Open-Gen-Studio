# 087 · Escala vectorial del Designer: repintar solo lo que cambia (2026-12-12)

Rama: `task/scale-render` (sobre `04ddf0cf`). Commits: `33d47cfb`, `148429da`, `1f1d1a47`. Evidencia del momento, no estado actual.

Cada cifra lleva su fuente entre corchetes. Los JSON están en `/tmp/ogs-vector-scale/`; los logs, en el scratchpad de la sesión (`<scratchpad>/*.log`). Donde la transcripción y los archivos discrepan, vale el archivo.

## Objetivo y límites

- Pregunta del usuario: ¿se acerca el Designer a lo que hace Illustrator o Inkscape con miles de objetos vectoriales?, ¿puede arrastrar un objeto entre miles sin lag? El punto de partida fue una prueba pública de Illustrator contra VectorCraft por fases (5k objetos de 10 nodos, 5k de 40, 10k de 50...).
- Línea base de peor caso: un portátil flojo (8 núcleos, 7,6 GB de RAM; `cores: 8` en los JSON, `free -m` de la sesión).
- Persistencia protegida intacta: no se tocó `persistDriver.ts`, `idb.ts` ni nada de `docs/persistencia-protegida.md`. El guardado al soltar queda como está.
- Solo sandbox (`npm run dev:sandbox`, puerto 5183, `.sandbox/data` desechable y recreado vacío en cada pareja de la v3); nunca `data/`. Sin fusionar.

## Qué cambió y por qué

Commit `33d47cfb` (perf: escenas vectoriales grandes repintan solo lo cambiado):

- `src/engine/design/vectorScene.ts`: caché de `Path2D` de 65.536 entradas, «del tamaño de la escena» según el commit (era de 256: con más objetos se reparseaban todos los trazados en cada frame); caja de pintura por forma, culling por área visible y área de cambio por forma de una capa vectorial.
- `src/engine/design/retainedPage.ts`: el planificador pide al diff de capa el área cambiada de las capas vectoriales planas; la memoria de página guarda la fase sub-píxel.
- `src/engine/design/render.ts`: el stage usa la página retenida en cualquier vista sin girar, compuesta con su desfase sub-píxel y copiada 1:1; `drawText` pasó a `textLayout.ts` por el límite de tamaño.
- `src/engine/design/doc.ts`: `unionBox` sin spread (daba `RangeError` con 150k cajas).
- `src/components/designer/pointerGesture.ts`, `NavigatorModule.tsx`, `LayersModule.tsx`: el Navigator y las miniaturas de capa se redibujan al soltar el puntero, no en cada movimiento del arrastre.
- `tests-e2e/vector-scale-performance.spec.ts` (nuevo), `tests-e2e/shapeHelpers.ts` (`setup` sigue la barra lateral de 084), `scripts/check-test-discovery.mjs`, `docs/map.md`.

Commit `148429da` (fixes de la revisión independiente):

- `render.ts`: el stage usaba la página retenida solo si había una traza grabando (`traceStatus() !== null`); ahora lo hace siempre en el canvas del editor.
- `retainedPage.ts`: con fase sub-píxel el área sucia crece 1 px (la página se dibuja desplazada); el diff por forma exige además las mismas versiones de búfer.
- `vectorScene.ts`: `shapePaintMargin` usa `strokeReach` (inglete, remates cuadrados, trazo exterior), trazos con `scaleStroke`, el estiramiento de formas giradas, marcadores y desenfoque; el diff de capa compara todos los campos salvo `shapes` (`depthOrder` y futuros).
- `pointerGesture.ts`: un movimiento sin botón, una captura perdida o un blur de ventana terminan el gesto (recupera un `pointerup` perdido).
- `tests/vector-scene.test.ts` (nuevo, 9 tests en 4 bloques): `vectorShapesChange`, márgenes y culling, planificador con fase sub-píxel y previews que esperan al soltar. El banco admite `VECTOR_PERF_TRACE=0`.

Commit `1f1d1a47` (auditoría externa):

- `src/components/designer/thumbSlices.ts` (nuevo) y `LayersModule.tsx`: la miniatura de 64 px de una capa vectorial plana de 400+ formas se pinta en tandas de 6 ms entre frames sobre un lienzo auxiliar que se cambia al terminar (antes tardaba hasta un segundo de un solo frame al soltar).
- `vector-scale-performance.spec.ts`: ventanas de medición corregidas (ver ronda 5), `docs/map.md`.

## Banco

`tests-e2e/vector-scale-performance.spec.ts`, Chrome con cabeza (`--headed`), viewport 1500×940, dpr 1, Chrome 153 sobre la compilación de desarrollo de Vite. Una capa vectorial en una página de 1920×1080 con N objetos Bézier cerrados con relleno y trazo, inyectados por script (mismo fixture antes y después).

| Fase | Objetos | Nodos totales |
|---|---|---|
| 1 | 5.000 | 50.000 |
| 2 | 5.000 | 200.000 |
| 3 | 10.000 | 500.000 |

Las fases 4 y 5 (20k y 40k objetos) están definidas en el banco pero no se ejecutaron. Por fase: 3 repeticiones, cada una con un arrastre real de ratón de un objeto en 30 pasos de `mouse.move` de (2; 1,2) px, 60×36 px en total, y 1,5 s de observación tras soltar. Se mide en la página: huecos de `requestAnimationFrame`, Long Animation Frames (LoAF), planes de la página retenida (`same`/`region`/`full`) y, al final de la fase, una prueba de píxeles (página retenida contra composición completa).

## Rondas de medición

Todas con 3 repeticiones por fase salvo que se diga otra cosa. Las cifras de ms son medianas de las repeticiones, calculadas de los JSON. `loafTotal` es la suma de la duración de los LoAF de la repetición (métrica antigua, ver abajo).

### 1. Línea base (`main` más el banco, con traza) [before.json]

- Ejecutado: fases 1-3, traza `render, designer, history, browser, memory` activa, sandbox con datos limpios.
- Mostró (p95 de hueco / hueco máximo / `loafTotal`): fase 1, 448,7 / 565,1 ms / 9,9 s; fase 2, 1.161,9 / 1.669,9 ms / 17,0 s; fase 3, 2.384,9 / 3.330,5 ms / 76,4 s. Primer pintado 321 / 1.225 / 2.743 ms. Planes 0 (en `main` el stage no usa la página retenida sin FX).
- Problema: esas métricas heredaban los defectos de la ronda 5 (ventanas de LoAF); el hueco p95 sí es utilizable.

### 2. Primera ronda «después» (el error de la traza)

- Una ejecución intermedia sobre el árbol de trabajo, previa al commit, también con traza [after.json]: p95 / máximo / `loafTotal`: fase 1, 146,4 / 259,6 ms / 3,7 s; fase 2, 294,9 / 1.134,5 ms / 7,6 s; fase 3, 458,1 / 1.486,7 ms / 15,8 s.
- La pareja sobre `33d47cfb`, ambas con traza [final-before.json, final-after.json]: antes, p95 476,4 / 1.015,5 / 2.172,2 ms y `loafTotal` 10,7 / 15,7 / 59,8 s; después, p95 64,0 / 62,8 / 885,3 ms y `loafTotal` 1,2 / 2,9 / 17,1 s (fase 3 con planes `full` por razón `page` en la repetición 0 y desplazamientos 4,9 / 0 / 0, o sea deriva).
- Problema (revisión independiente, `fusionable no`): el camino retenido solo se activaba con una traza abierta (`render.ts`, `traceStatus() !== null`). El banco abría una traza, así que las cifras «después» medían un camino que un usuario normal no recibe. Las cifras de esta ronda **no valen como evidencia del caso**; quedan como historia.

### 3. Ronda sin traza (`VECTOR_PERF_TRACE=0`) tras `148429da`

- Ejecutado: fases 1-3 sin traza, rama contra `main`. El «después» corrió sin traza con el camino retenido activo (planes `region` 31-33, `full` 0) [notrace-after.json]. El «antes» (`main`) se cortó en la fase 3 (ver incidentes): fase 3 con 2 repeticiones, sin prueba de píxeles de esa fase [notrace-before.log].
- Mostró (p95 / máximo / `loafTotal`), antes → después: fase 1, 396,8 / 553,7 ms / 9,4 s → 61,3 / 165,4 ms / 1,2 s; fase 2, 1.089,5 / 1.382,1 ms / 16,3 s → 53,3 / 847,0 ms / 2,4 s; fase 3 (2 reps antes), 2.521,6 / 3.477,8 ms / 75,9 s → 78,0 / 1.822,8 ms / 6,4 s. Primer pintado: 310 / 1.234 / 2.943 ms → 287 / 990 / 2.615 ms [notrace-after.json, notrace-before.log].
- Problema: lo señaló la auditoría externa (ronda 4). El «tiempo bloqueado» no era fiable.

### 4. Auditoría externa (Opus externo, veredicto «parcialmente»)

Veredicto: resultados demostrados parcialmente. Lo confirmado: la mejora del arrastre es real y se repite en tres parejas de ejecuciones en órdenes distintos; la comparación es justa (en `main` el stage nunca usa la página retenida, por eso `plans` vale 0 en los «antes»); elegir la repetición 0 no favorece al «después» (es su peor repetición). Hallazgos:

1. Fuga de ventana LoAF (alta): el observer entrega tarde y el banco vaciaba `rec.loaf` sin `takeRecords`. El `loafMax` de cada repetición coincidía con el `gapMax` de la anterior (p. ej. fase 3: 1.954 y 1.811, el `gapMax` previo; en fase 2, 853,2) y la repetición 0 de la fase 3 traía un LoAF de 3.164 ms anterior a la ventana (primer pintado o inyección). Era además `duration`, no `blockingDuration`.
2. Deriva entre repeticiones (alta): `movedBy` salía 15,3 / 133,2 / 0 en vez de lo esperado (~86,6 u.), igual antes y después. Solo se reponía el objetivo; un `mousedown` sobre otro objeto arrastraba ese (`tools/move.tsx:95-99`).
3. Atribución sin respaldo (media): «React y guardado» no estaba en los datos. El único perfil (`prof-after-phase2.cpuprofile`, anterior a los commits) mostraba ~960 ms de `paintShape` bajo `drawLayer` desde un efecto de React (la miniatura de capa) frente a unos 100 ms de guardado; React en desarrollo sumaba ~800 ms.
4. Alcance de la prueba de píxeles (media): usa escala 0,5, fase 0 y un solo paso tras reset; no pasa por la ruta sub-píxel del stage ni por el zoom real 0,693. En `main` el plan es siempre `full` y la diferencia 0 es trivial. La diferencia máxima de 5/255 en un píxel de esquina se explica por antialiasing; una costura real daría más de 100.
5. Ruido del primer pintado (baja): rangos entre ejecuciones fase 1 310-420 contra 287-461 ms; fase 2 1.025-1.234 contra 779-990 ms; fase 3 2.376-2.943 contra 2.182-2.896 ms. Solo la fase 2 apunta a mejora.
6. También: la ejecución no queda ligada a un hash de commit y faltaban datos en el «antes» sin traza (se saca del log).

Respuesta: se corrigió el banco y se atacó el pico restante (la miniatura de capa) en `1f1d1a47` (ver Qué cambió). La atribución se rehízo con `releaseScripts` en lugar de afirmarla.

### 5. Banco corregido v3 [v3-after.json, v3-before.log]

- Cambios del banco: los frames largos se cuentan por `startTime` dentro de la ventana de arrastre (`mousedown`→`mouseup`) o de los 1,5 s posteriores; `takeRecords()` antes de desconectar; se registran `blockingDuration` y los scripts de cada LoAF de la liberación; la capa se restablece entera en cada repetición; se informan objeto movido y distancia.
- Ejecutado (`compare.sh`): fases 1-3, sin traza, `--headed`, sandbox con datos recreados vacíos en cada lado, primero la rama (`v3-after`) y después `main` con el mismo banco copiado (`v3-before`).
- `v3-after`: 3 repeticiones en las tres fases, sin errores. `v3-before`: la ejecución se paró a mano en la fase 3 por poca RAM; fase 3 con **2 repeticiones**, sin prueba de píxeles de esa fase; fases 1-2 con 3 [v3-before.log].
- Mostró: tabla siguiente. En las 3 fases, un objeto movido, el objetivo previsto, repeticiones con el mismo desplazamiento (`movedObjects` 1, `wasTarget` true).
- Distancia movida: 19,5 / 8,7 / 7,7 u. (`movedDist`, hipotenusa; en x, `movedBy` 15,3 / 7 / 6,5) por repetición en las fases 1/2/3, idéntica antes y después, frente a las ~101 u. (~86,6 en x) del arrastre nominal de 60×36 px a zoom 0,693. Causa: el ajuste (snap). La escena solo tiene formas vectoriales, así que el modo es `design`, y `snapOptsFor` (`src/engine/design/snap.ts`) da `on: mode === 'design'` salvo lo guardado en `ui.snapByMode`; el banco llama a `setUi({ snap: { on: false } })`, que no toca `snapByMode`, y `objMove.move` (`tools/move.tsx`) lee `snapOptsFor(doc, ui.snapByMode)`. El arrastre se ajusta a los vecinos igual en `main` y en la rama (mismo código), así que la comparación no se altera y el coste del ajuste forma parte del trabajo medido. Verificado en el código; no se corrió el banco con el ajuste apagado.
- Primer pintado v3 (informativo, ruido según la auditoría): antes 278 / 1.078 / 2.632 ms [v3-before.log]; después 179 / 666 / 2.011 ms [v3-after.json].

## Tabla final (v3, medianas)

Antes = `main` (fases 1-2: 3 repeticiones; fase 3: **2 repeticiones**). Después = rama en `1f1d1a47` (3 repeticiones). Valores: «bloqueo» = suma de `blockingDuration` de los LoAF en la ventana; «hueco» = hueco entre frames durante el arrastre; «liberación» = los 1,5 s tras soltar [v3-before.log, v3-after.json].

| Métrica | F1 antes → después | F2 antes → después | F3 antes → después |
|---|---|---|---|
| Bloqueo en arrastre | 4.418 → 79 ms | 9.956 → 552 ms | 59.916 → 960 ms |
| Hueco p95 | 381,6 → 54,3 ms | 1.011,1 → 57,0 ms | 2.515,0 → 73,4 ms |
| Hueco máximo | 451,4 → 117,2 ms | 1.248,4 → 75,0 ms | 3.539,8 → 636,0 ms |
| Bloqueo al soltar | 352 → 8 ms | 781 → 203 ms | 3.284,5 → 1.636 ms |
| Hueco máximo al soltar | 490,4 → 157,3 ms | 606,4 → 461,2 ms | 2.264,4 → 1.096,2 ms |
| Objeto movido / distancia | 1 / 19,5 u. | 1 / 8,7 u. | 1 / 7,7 u. (ambos lados) |
| Planes (después, por repetición) | region 30-31, full 0-1 | region 30-31, full 0-1 | region 31, full 0-1 |

- Los planes del «antes» son `same`/`region`/`full` = 0 (el stage no usa la página retenida) [v3-before.log]. En el «después» hay un solo `full` por fase, en la repetición 0 (razón `no area`); el resto son `region` (30-31) y, en la fase 1, un `same` en esa repetición [v3-after.json].
- Con 2 repeticiones en la fase 3 «antes», la mediana es la media de las dos; no es comparable en rigor con la de 3.
- Prueba de píxeles tras los arrastres [v3-after.json]: fase 1, 0 canales por encima de 2 (máx. 1); fase 2, 2 canales (máx. 5); fase 3, 1 canal (máx. 3). Antes (fases 1-2): 0 y máx. 0, trivial porque el plan es `full` [v3-before.log].
- Atribución del pico de liberación (`releaseScripts`: duración de scripts dentro de los LoAF, 4 primeros, [v3-after.json]): en la fase 3, las repeticiones 0 y 1 las encabezan `IDBTransaction.oncomplete idb.ts` (423 y 312 ms) y `IdleRequestCallback persistDriver.ts` (238 y 62 ms), con `step thumbSlices.ts` en 12 y 25 ms; en la repetición 2 (la de la mediana, 1.636 ms de bloqueo) encabezan `dispatchDiscreteEvent` de React (694 ms) y `release pointerGesture.ts` (385 ms), por delante de `idb.ts` (318 ms) y `persistDriver.ts` (56 ms). En la fase 2, `step thumbSlices.ts` llegó a 364 ms en la repetición 0.

## Revisiones

- Revisión independiente (solo lectura, sobre `33d47cfb`): veredicto `fusionable no`, 1 crítico y 4 altos/medios, corregidos en `148429da`: (1) camino retenido ligado a la traza; (2) áreas sucias sin tener en cuenta la fase sub-píxel; (3) `shapePaintMargin` corto con inglete, trazo exterior, `scaleStroke` y formas giradas, con regresión posible en exportación por el culling; (4) `vectorShapesChange` con lista blanca de campos y sin versiones de búfer; (5) `pointerGesture.ts` podía dejar punteros retenidos para siempre. Los huecos de test que señaló se cubrieron con `tests/vector-scene.test.ts` (9 tests).
- Auditoría externa: «parcialmente» (ronda 4). Tras ella: banco v3, miniaturas por tandas, atribución con `releaseScripts`.
- Suite completa sobre `1f1d1a47`: 830 ficheros pasan y 5 se omiten; 5.940 tests pasan, 5 esperados como fallo, 5 omitidos [scale-npmtest.log]. Tras el ajuste del Navigator, 19 tests de interfaz fallaron (jsdom sin contexto 2D; esperaban `drawDoc` en documentos pequeños): las escenas pequeñas recuperaron el camino directo y la suite volvió a pasar entera.

## Incidentes

- Primera caída: en la ejecución sin traza del «antes», con `main` en la fase 3 (bloquea la página más de 75 s por arrastre, `loafTotal` 75,8 s y 76,0 s [notrace-before.log]), el navegador se colgó. Solo hay 2 repeticiones de esa fase.
- Segunda caída: durante `v3-before`, también en la fase 3 de `main`, el usuario avisó de que la instancia se congelaba y amenazaba con bloquear la máquina. Con 540 MB de RAM disponible (columna `available` de `free -m`; 260 MB `free`, de 7.661 MB) se detuvo `compare.sh`, se mataron Playwright y su Chromium y se apagó el sandbox propio. De ahí las 2 repeticiones de la fase 3 «antes».
- Ambas veces el banco quedó interrumpido; el worktree se restauró a la rama.

## Ajuste antes de fusionar: Navigator por tandas

- El perfil de la ventana de soltar (fase 3, `nav3-phase3.cpuprofile`) mostró, además del guardado (`disk.ts` `send`/`fetch` ~360 ms), la vista previa del Navigator dibujada de una vez y un `drawImage` de 156 ms en la copia final de las miniaturas: un canvas de GPU aplaza todo el rasterizado a esa copia y deshacía las tandas.
- Cambio: `thumbSlices.ts` pinta también el Navigator por tandas de ~6 ms (documento sin FX; con FX, `drawDoc` de una vez) sobre un canvas de CPU (`willReadFrequently`), que rasteriza cada tanda al dibujarla. Mismas escalas que antes (Navigator estirado a su caché, miniatura encajada).
- Exactitud: la vista previa por tandas frente a `drawDoc` a 220 px, misma escala y mismo tipo de canvas: 0 canales con diferencia > 2, máximo 1/255 de 109.120 canales [navproof2.json]. Una primera comparación con escala distinta por eje daba diferencias grandes por desplazamiento sub-píxel en figuras de 2 px [navproof.json]; no era un error de las tandas.
- Medido solo «después», fase 3, 3 repeticiones, sin traza [nav3b.json]: bloqueo al soltar 690 / 632 / 549 ms (mediana 632, frente a 1.636 en v3), pausa máxima al soltar 647-784 ms; los scripts del soltar ya son solo `idb.ts` (305-359 ms) y `persistDriver.ts` (54-64 ms). Bloqueo durante el arrastre 338-605 ms. Una sola ejecución: indicativo, no tabla definitiva.

## Qué queda

- Al soltar en la fase 3 (10k objetos) quedan ~1,6 s de bloqueo (mediana 1.636 ms; 740-2.088 ms por repetición), repartidos entre el guardado (IndexedDB y `persistDriver.ts`, persistencia protegida: tocarlo exige autorización explícita, contratos conservados, pruebas y revisión independiente) y, en la repetición de la mediana, el despacho de React y `release` de `pointerGesture.ts` (las vistas previas que esperan al soltar), que no son persistencia.
- Tras el ajuste del Navigator, el bloqueo que queda al soltar es el guardado (persistencia protegida).
- La prueba de píxeles no recorre la ruta sub-píxel del stage (escala 0,5, fase 0); la diferencia de hasta 5/255 queda atribuida a antialiasing por la auditoría, no demostrada.
- Todo medido en la compilación de desarrollo de Vite/React (infla el coste de React) y en una sola máquina.
- El banco arrastra con el ajuste (snap) activo: `setUi({ snap: … })` no lo apaga; para apagarlo habría que fijar `snapByMode.design.on = false`. No cambia la comparación.
- Fases 4 y 5 (20k y 40k objetos) sin medir.

## Cómo reproducir

Desde un worktree propio, con el sandbox arriba (`npm run dev:sandbox`, puerto 5183, datos vacíos):

```bash
VECTOR_PERF_LABEL=v3-after VECTOR_PERF_PHASES=1,2,3 VECTOR_PERF_TRACE=0 \
  npx playwright test tests-e2e/vector-scale-performance.spec.ts --headed --reporter=list --timeout=860000
```

- `VECTOR_PERF_LABEL`: nombre de la ejecución; resultados en `/tmp/ogs-vector-scale/<label>.json` y capturas `<label>-phaseN.png`.
- `VECTOR_PERF_PHASES`: fases a correr, por defecto `1,2,3` (también existen 4 y 5).
- `VECTOR_PERF_TRACE=0`: sin traza (como trabaja un usuario); por defecto abre una traza.
- `VECTOR_PERF_PROFILE`: si se define, perfil de CPU de la repetición 0 de cada fase en `<label>-phaseN.cpuprofile`.
- El «antes» se mide en `main` con el banco y `shapeHelpers.ts` copiados desde la rama (`git checkout task/scale-render -- tests-e2e/vector-scale-performance.spec.ts tests-e2e/shapeHelpers.ts`), sandbox reiniciado y vacío. La fase 3 de `main` bloquea la página más de un minuto por arrastre y agota la RAM de un portátil flojo: no tocar la ventana del navegador ni lanzar nada más pesado durante la medición.
- Las unidades: `npx vitest run tests/vector-scene.test.ts`.
