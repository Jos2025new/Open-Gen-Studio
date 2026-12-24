# Pendientes: índice priorizado

Lista única de lo abierto, ordenada por prioridad y con su **fecha de origen**. Sincronizada el 2026-12-21 sobre `main` (`244f57e3`). Lo ya resuelto está en [pendientes-cerrados](pendientes-cerrados.md), con su evidencia.

**Prioridad** (criterio del usuario): *crítico* = promesa rota (el modelo o proveedor nunca cambia solo, nunca gastar más de lo mostrado, una alerta nunca dice algo falso), entregable equivocado, fricción de uso, datos y claves. *Alto* = velocidad o interfaz que se frena con el uso, y riesgos de dinero o datos que se pueden acotar. *Medio* = probar o completar. *Bajo* = opcional o sin decidir.

**Cómo se mantiene.** Una fila por ítem, con ID estable (A1, B2…) usado en los archivos de detalle. Al cerrar uno: se quita de aquí y de abierto en su detalle y pasa a [cerrados](pendientes-cerrados.md) con commit o test. Evidencia: **código**, **test**, **sandbox** (`5183`), **usuario**, **informe** (2026-10-21), **propuesta**.

## Núcleo de nodos, UX-F1 y cierre UX Designer (2026-12-21)

- **Diferido a Olas 2–5 (`task/ux-f1` fusionada en `main` `bc5ae443`):** personas dedicadas `Photo`/`Video`/`Audio`, perfiles de espacio/`QuickAccess`, Curva 2D/Histograma, Timeline multipista/`-14 LUFS`, nodos `develop`/`sequence`/`audiomix`, y ampliación de `Ctrl+K`. Ver [081](history/081-2026-12-W49-ux-f1.md), [082](history/082-2026-12-W49-ux-f1-bloques-ab-packs-movil.md) y [ux-next](ux-next/README.md).
- **Cierre UX de Designer y TopBar (`244f57e3` + `task/new-doc-presets`):** Bloques A (`A1–A4`) y B (`B1–B4` `ExportPanel` `Simple | Advance`), `New Document / Presets (Simple | Advance)`, móvil `375 px` y `UI7` (`Pages`, TopBar sobria) completados.
- **Siguiente bloque prioritario de Export y Designer (2026-12-21, registrado para abordar pronto):**
  - **Motor de exportación Pro y codificadores:** (1) ampliar formatos de alta precisión (`PNG 16-bit`, `TIFF 16-bit`, `TIFF CMYK`, `EXR`) para soportar `Drawing / Selection / Layer` y escalas (no solo `Canvas` a tamaño nativo); (2) añadir compresión configurable en TIFF (`/x/io/encode`: `None / LZW / Deflate / JPEG + calidad`); (3) inyectar chunk `pHYs` de DPI real en PNG y ampliar controles de PDF/rasterización.
  - **Reorganización de `Transform & Page` (`Crop` en `panelModules.ts`):** separar `Align` (a `Props`), `Page & crop` y `Guides & rulers`.
  - **Recorrido visual exhaustivo de `New Document` (`Create`)** con Hydrogen (incluyendo `Simple | Advance`, `Templates`, `Library` y popups).

## Núcleo de nodos y kits de Library

El núcleo de nodos (ADR 0031), el hilo por agente, la puerta `paidSend`, los tickets y la rejilla espacial (`p10`) están en `main` (resumen en [076](history/076-2026-11-W47-master-dinero-dplus.md)). Sigue abierto:

### Abierto tras los kits de Library (2026-11-25)

- **Agente con kits y un modelo real** (*pendiente de verificación*, 2026-11-24): `library.item.add`, `library.item.save`, `library.item.insert`, `library.font.list` y `{token}` solo se han probado con tests, nunca con un modelo de pago; requiere modelo, gasto máximo y sí del usuario ([biblioteca-kits](features/biblioteca-kits.md)).
- **Tokens que faltan** (*medio*, 2026-11-25): espaciado, peso, colores de efectos y colores que no son hex aún no se enlazan (`radiusToken` y `widthToken` ya están). Falta abrir un archivo exportado en Figma o Penpot reales.
- **Piezas de kit que faltan** (*medio*, 2026-11-24): miniaturas de componentes, «New style» a partir de referencias y versiones guardadas en `Fonts` (plantillas de documento `libraryTemplate.ts` ya están).

### Abierto tras la sesión maestra 8 (2026-11-23)

- **Prueba real con proveedor de pago en sandbox** (*pendiente de verificación*, 2026-11-23): requiere clave del usuario en `5183` y modelo + coste máximo aprobados (ADR 0004): precios exacto/estimado/desconocido, límite de gasto, Cancel y «Warn after a reload during a send».
- **Decisión de colocación nodal (`nodes.node.add` y propuesta estilo Blender)** (*decisión*, 2026-11-23): hueco libre vs. posición explícita, regla de paneles (2 `it.fails` en `tests/adversarial-haiku-p10d.test.ts`), y enfoque Blender (`bus/20261123-neon-blender-nodos.md`: cursor, `WeakMap<Graph, GraphIndex>`, culling/LOD < 20 %, tope en hit-zones).
- **Confirmación de gasto en reescritura automática** (*decisión*, 2026-11-23): decidir si `rewritePrompts` (`src/engine/agent/planSettings.ts`) debe pedir confirmación de gasto.
- **Notas menores de cierre (Hydrogen) y altos/medios de D+ (Neon)** (*alto/medio*, 2026-11-23): `scripts/check-paid-send.mjs:28-31` (`resolveTarget`) con `?query`/`#hash`/rutas `/src/...`; falso `COMMAND_REVIEW_CHANGED` en lote parcial tras 402 (`sendInputs.ts:212`); `OVER_LIMIT` en `lowerBound` (`paidSend.ts:68`); `bindDynamicFingerprint` sin reintento (`specialSends.ts`); `[write, spend]` fallido; `approveNodeRunNow` sin guardia para `runIds` vacío; `priceFromEstimate` ignora `unbounded` con `usd === 0`; `compactApprovalTickets` puede purgar `plan:<itemId>` en planes `error`/`partial`.
- **Hallazgos menores de Haiku en sandbox (sin proveedor)** (*alto UX / medio*, 2026-11-23): primer uso en modo local sin LLM confuso, Local Sketch genérico y falta de etiqueta «Free» (más medios en [075](history/075-2026-11-W47-master-dinero-checks.md) y 073).

## Por impacto visible

1. **Panel de exportación (`B4`) y presets unificados** (*abierto*, 2026-11-08 / 2026-12-21): no tocar `ExportPanel` hasta que llegue la maqueta del usuario; además, unificar los presets de tamaño con categorías (`Share / Print / Work / Apps`) entre `Edit pages`, `DocumentMenu` y `ExportPanel`.
2. **Nodos del sistema fuera del lienzo de Nodes normal** (2026-11-17): `ordinaryGraph` ya los oculta en Nodes y los ofrece en omnicanvas (`omnicanvas*.test.ts`, `adversarial-p7-add-node.test.ts`); falta que cada space se abra mostrando sus nodos del sistema. [plan](propuesta-todo-es-un-nodo-plan.md)
3. **Paso 13 · puertos propios y cables entre ventanas** (2026-11-17): espera boceto aprobado. Va después de **Referencias que fallan en silencio** (hechos 1, 3 y 4; punto 2 a medias: falta imagen/entradas de doc/library/space, nodos no idempotentes, versionar esquema de puertos e integridad de modelo/proveedor inexistente, [propuesta-contratos-puertos](propuesta-contratos-puertos.md)).
4. **Pasos 10 y 11** (dos agentes en un chat; ejecutar y parar por nodo): los hace el usuario. [plan](propuesta-todo-es-un-nodo-plan.md)
5. **Migrar datos reales a SQLite**: necesita aprobación expresa. [detalle](pendientes-sistema.md)
6. **Tests intermitentes en la suite completa**: `writer-lock-panel` y `path-boolean` ([persistencia-protegida](persistencia-protegida.md), [detalle](pendientes-sistema.md)).
7. **Pasos 14 y 15** (JSON, CLI, MCP): pueden esperar.

## Lo más crítico ahora

### Abierto en código, decisiones o despliegue

1. **A3 · Keep/Change no nombra los dos proveedores** (2026-10-21): única falla del informe (verificación visual de ADR 0025 en **A4**). [detalle](pendientes-agente.md)
2. **A6 · El agente se saltó las tomas en imagen** (2026-10-21): entregable equivocado; investigar por qué no retuvo el orden antes de tocar nada. [detalle](pendientes-agente.md)
3. **B2 · Arreglos del relay sin llevar a la app real (`Open_Gen_Studio/`)** (2026-10-21): lo de NanoGPT no se guarda allí hasta integrar y reiniciar (el usuario dijo que no es urgente). [detalle](pendientes-agente.md)

Después, por riesgo: **B3** (el presupuesto no es un máximo), **B4** (variación $15.46 → $15.45 sin generar), **A7** (plan inválido tras Continue), **C1** (guardado, fases 2–3) y **D14** (rendimiento del Designer).

### Solo verificación manual / con proveedor

1. **C0 · Indicador «Connected» con servidor caído**: resuelto en código (`TopBar.tsx:22`, `TopBarHub.tsx`, `SaveIndicator.tsx`); falta prueba visual de caída en vivo en sandbox. [detalle](pendientes-sistema.md)
2. **A4 y pruebas de sandbox pendientes** (`2026-10-21` / `2026-10-23`): repetir la prueba visual de ADR 0025 (**A4**) y comprobar en sandbox lo de [050](history/050-2026-10-W43.md#pendiente) y la auditoría del Designer ([051](history/051-2026-10-W43.md#pendiente): Keep Opacity, texturas, presión simulada, Trim, SVG Glow, hit-test de elipse/línea, D30).
3. **B1 · Posible cobro de $0.068 por generación interrumpida** (2026-10-16): comprobar en el panel del proveedor. [detalle](pendientes-agente.md)

## Archivos de detalle

- [pendientes-agente](pendientes-agente.md): agente (`A1–A28`) y proveedores, precios y coste (`B1–B14`).
- [pendientes-sistema](pendientes-sistema.md): datos, guardado, calidad y pruebas (`C0–C18`), funciones propuestas (`F1–F7`), decisiones y ramas (`G1–G8`).
- [pendientes-designer](pendientes-designer.md): Designer, formas, brocha y render (`D1–D80`).
- [pendientes-gui](pendientes-gui.md): interfaz por espacios, Home, tarjetas del chat, `B4` (`ExportPanel`) y presets unificados (prioridad y origen en su cabecera).
- [pendientes-cerrados](pendientes-cerrados.md): lo hecho, superado u obsoleto, con evidencia.
- Otras fuentes únicas: [render-estado](render-estado.md) (`D14`), [modelos-pruebas](modelos-pruebas.md) (`A22`), [fx-pruebas](fx-pruebas.md) (`D16`), [gui-cohesion-pruebas](gui-cohesion-pruebas.md).

## Lista abierta por área

### Agente (A) · [detalle](pendientes-agente.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| A3 | Keep/Change no nombra los dos proveedores (falla del informe) | crítico | 2026-10-21 |
| A4 | Repetir la prueba visual del sandbox (1 falla, 4 dudosas, 9 sin ver) | crítico | 2026-10-21 |
| A6 | Tomas en imagen saltadas antes del vídeo | crítico | 2026-10-21 |
| A7 | «1 problem to fix» / «could not produce a valid plan» tras Continue | alto | 2026-10-21 |
| A8 | Decisión: tarjeta extra al nombrar un modelo | medio | 2026-10-21 |
| A9 | Probar vídeo con 3 referencias (tope de coste antes) | medio | 2026-10-21 |
| A10 | Sin comprobar: tope 1,5×, crédito vídeo/audio/máscaras, «cámbialo igual» | medio | 2026-10-21 |
| A11 | Tamaño del contexto del agente (37 000 a 50 000 tokens) | medio | 2026-10-21 |
| A12 | Paso 6 (`agent-baseline.mjs`) con LLM real sin ejecutar (`ctx.userText` resuelto) | medio | 2026-10-19 |
| A13 | Notas de operaciones en inglés; falso positivo de continuidad | medio | 2026-10-20 |
| A14 | Cola de agentes («cuando X termine, haz Y»), sin código | medio | 2026-10-16 |
| A15 | Tras 038: triggers amplios, guías faltantes, fallback de realismo | medio | 2026-10-15 |
| A16 | `agentMetrics`, `realism` por op, UI de esfuerzos, selector de roles | bajo | 2026-10-14 |
| A17 | Precisión de `remove_bg`, `extract_frame`, `create_voice` | medio | 2026-10-08 |
| A18 | Cortes de `grid_split` con generación real | medio | 2026-10-07 |
| A20 | Referencia a imagen anterior («de ella») no dispara la puerta | bajo | 2026-10-08 |
| A21 | Bucle de tarjetas con vídeo caro y P2 a P4 | medio | 2026-10-08 |
| A22 | Modelos y prompting: prueba visual de shot-consistency y ref-roles | medio | 2026-10-14 |
| A23 | Decisión: cápsulas de respuesta rápida | bajo | 2026-10-21 |

### Proveedores, precios y coste (B) · [detalle](pendientes-agente.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| B1 | Posible cobro de $0.068 por generación interrumpida | crítico | 2026-10-16 |
| B2 | Relay de NanoGPT sin llevar a la app real (`Open_Gen_Studio/`) | crítico | 2026-10-21 |
| B3 | El presupuesto no es un máximo (avisa, se puede seguir) | alto | 2026-10-08 |
| B4 | Gasto $15.46 → $15.45 sin generar, sin atribuir | alto | 2026-10-21 |
| B5 | 3D (Tripo) «Failed to fetch»: host fuera de la lista, sin verificar | medio | 2026-10-18 |
| B6 | fal.ai sin probar; subir vídeos grandes | bajo | 2026-10-08 |
| B7 | Prueba con gasto real de voz y efectos (usuario) | medio | 2026-10-08 |
| B8 | Modelos `-spicy` excluidos de forma provisional | bajo | 2026-10-08 |
| B9 | «Download failed (404)» en sesión previa del sandbox | bajo | 2026-10-21 |
| B13 | Reglas de entradas por proveedor por verificar (fal/Atlas, OpenRouter, vídeos/audios) | medio | 2026-10-26 |
| B14 | Prueba real del proxy de claves y del llavero | alto | 2026-11-13 |

### Datos, guardado, calidad y pruebas (C) · [detalle](pendientes-sistema.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| C0 | «Connected» con servidor caído (hecho en `TopBar.tsx`/`TopBarHub.tsx`; validar visual) | medio | 2026-10-21 |
| C1 | Guardado protegido, fase 2 y 3 (commit atómico, borrados, historial) | alto | 2026-10-16 |
| C2 | Probar «Delete all» y el webm real de H5 en el sandbox | medio | 2026-10-16 |
| C3 | Rescate de la pestaña abierta (probablemente obsoleto) | bajo | 2026-10-18 |
| C4 | Conflicto de guardado de las 17:49, sin analizar | medio | 2026-10-18 |
| C6 | Limpiar copias `data.bak-*` | bajo | 2026-10-08 |
| C7 | Unificar datos repetidos de proveedores | bajo | 2026-09-24 |
| C8 | Tests intermitentes con carga (4, 11 y `writer-lock` 15c) | medio | 2026-10-08 |
| C9 | Partir `src/engine/providers/nanogpt.ts` (31.2 KB; `context.ts` y `shell.css` ya bajaron) | medio | 2026-10-07 |
| C10 | Cobertura por riesgo: recorridos completos en sandbox | medio | 2026-10-08 |
| C12 | Carga de la app: paquete de 1,64 MB | bajo | 2026-10-08 |
| C13 | Medir por recorridos reales | medio | 2026-10-08 |
| C14 | Una regla, un propietario (sacar políticas del runtime) | medio | 2026-10-08 |
| C15 | CI: falta flujo de `npm test` (`.github/workflows/release-desktop.yml` ya existe) | medio | 2026-10-27 |
| C16 | ESLint más amplio (`oxlint` para `react-hooks/*` ya corre en `check-all.mjs`) | bajo | 2026-10-27 |
| C17 | Probar en pantalla el cierre de gasto y la reconexión del cable sin salida | medio | 2026-10-29 |
| C18 | Investigar posible solapamiento de acciones con «Continue once» | medio | 2026-10-29 |

### Funciones propuestas (F) · [detalle](pendientes-sistema.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| F1 | Producción de varios planos revisable y retomable | medio | 2026-10-08 |
| F2 | De Nodes a la entrega (`join_clips` en Nodes, montaje mínimo) | medio | 2026-10-08 |
| F3 | Continuidad: revisión humana antes que automática | bajo | 2026-10-08 |
| F4 | Ejecución fuera de la pestaña | bajo | 2026-10-08 |
| F5 | Importar el `.zip` de datos | bajo | 2026-10-08 |
| F6 | Recortar un vídeo o quitarle el audio | bajo | 2026-10-08 |
| F7 | Quitar el fondo de un vídeo | bajo | 2026-10-08 |

### Decisiones del usuario y ramas (G) · [detalle](pendientes-sistema.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| G1 | Aprobación formal de ADR 0005, 0006, 0008, 0009 (y 0015) | medio | 2026-10-08 |
| G2 | Poner la app real al día (migra sus datos: copia y aprobación antes) | alto | 2026-09-25 |
| G3 | Publicar la app (plataforma, acceso, claves) | medio | 2026-09-25 |
| G4 | Estructura de QA con subagentes (sin comprobar si sigue) | bajo | 2026-10-09 |
| G5 | Sistema visual de tarjetas, pasos 3 a 5 y revisión visual | medio | 2026-10-20 |
| G6 | Sistema resuelve el modo claro a Claro (¿Blanco?) | bajo | 2026-10-21 |
| G7 | Pestaña «Look» en inglés (¿«Apariencia»?) | bajo | 2026-10-20 |
| G8 | `main` (`244f57e3`) adelante de `origin/main` pendiente de push; app real (G2) | bajo | 2026-10-27 |

### Designer, formas, brocha y render (D) · [detalle](pendientes-designer.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| D1 | Probar en el navegador brocha, zoom, modos, fusionar, rasterizar, espejo | medio | 2026-10-09 |
| D2 | Brocha SAI: mezcla húmeda, calidad, multiplicador de tamaño | medio | 2026-10-09 |
| D3 | Mismo campo fuera del Designer (preguntar antes) | bajo | 2026-10-09 |
| D4 | Presión con un lápiz real | medio | 2026-10-09 |
| D5 | Caché de FX con presupuesto de memoria (falta medir y liberar) | medio | 2026-10-09 |
| D6 | Máscaras: recorrido completo y sus dos contratos | medio | 2026-10-09 |
| D7 | Ajustes, grupos que componen y espacio de color | medio | 2026-10-09 |
| D8 | PSD y su promesa | medio | 2026-10-09 |
| D9 | Clics nativos en el menú FX cierran sin añadir capa | medio | 2026-10-09 |
| D10 | Prueba permanente con Inkscape | medio | 2026-10-11 |
| D11 | Nodos coincidentes a zoom bajo sin test propio | bajo | 2026-10-11 |
| D12 | Trazos raster antiguos se reconstruyen con diferencias | bajo | 2026-10-09 |
| D13 | Importar SVG de Inkscape con un archivo real | medio | 2026-10-13 |
| D14 | Render y rendimiento (render-estado: 18 + 9 pendientes) | alto | 2026-10-13 |
| D15 | Memoria del historial del Designer (parcial) | bajo | 2026-09-24 |
| D16 | Capas FX: plan de pruebas completo | medio | 2026-10-08 |
| D17 | Interfaz del Designer al estilo ibisPaint y Photoshop | medio | 2026-10-10 |
| D18 | Lineart que se deforma al encoger (10 % residual) | medio | 2026-10-13 |
| D29 | Borrar del disco los PNG de capas borradas o fusionadas (pide aprobación) | bajo | 2026-10-23 |
| D31 | Opción «compatibilidad completa con Inkscape» al exportar SVG | medio | 2026-10-24 |
| D34 | Edición de nodos dentro de Pen (figcraft) | medio | 2026-11-01 |
| D35 | Bote de pintura por región (figcraft) | medio | 2026-11-01 |
| D37 | Herramienta Width (figcraft) | bajo | 2026-11-01 |
| D38 | Espaciado de párrafo en el texto | bajo | 2026-11-01 |
| D39 | Merge del pathfinder (`Trim`, `Crop`, `Minus Back`, `Outline` ya existen) | bajo | 2026-11-01 |
| D40 | Booleanas entre capas | medio | 2026-11-01 |
| D41 | Arrastrar las manijas de Bend | bajo | 2026-11-01 |
| D42 | Caras de un trazado que se cruza a sí mismo (selección Face) | medio | 2026-11-01 |
| D43 | Reconstrucción exacta de curvas: corregida en código y tests; falta prueba visual | medio | 2026-11-01 |
| D44 | Calibrar los presets de lápiz (precisión física) | medio | 2026-11-01 |
| D45 | Desviaciones de los dabs frente a MyPaint | bajo | 2026-11-01 |
| D47 | Rediseño del panel Edit/Move (espera aprobación) | medio | 2026-11-01 |
| D48 | Prueba visual de la disposición de la tarjeta Brush | bajo | 2026-11-01 |
| D49 | Objetivo de arrastre de grupo ~12 ms entre fotogramas | medio | 2026-11-04 |
| D50 | Revisión visual de ajustes rápidos, marquee y golpe; atajo de traza | medio | 2026-11-04 |
| D52 | Sin ver: recalibración del frotado, presets propios y tecla repetida | alto | 2026-11-05 |
| D53 | Ajustes sin efecto con presets `lead` (siguen visibles) | medio | 2026-11-05 |
| D54 | Una pasada muy clara en 2H casi no se ve; grano grueso | medio | 2026-11-05 |
| D55 | Botones de capa Raster/Vector/Text y medir pincel a 1000 px (`×1/×10` y flotantes ya están) | medio | 2026-11-05 |
| D56 | Código de GIMP sin leer (falta la ruta) | bajo | 2026-11-05 |
| D57 | Guardado sin capas sin explicar; deshacer solo en memoria (protegida) | alto | 2026-11-05 |
| D58 | Aceptar o rechazar la ADR 0028 | medio | 2026-11-05 |
| D59 | Latencia: eventos predichos y canvas desynchronized sin probar | bajo | 2026-11-05 |
| D60 | Contrastar intercambio SVG con exportaciones reales (Illustrator, Figma, Canva) | medio | 2026-11-11 |
| D61 | Probar en sandbox modelo de objetos, ida y vuelta SVG y PDF con transparencia | medio | 2026-11-11 |
| D71 | Menús del Designer: guías débiles en miniaturas pequeñas | bajo | 2026-12-13 |
| D72 | «1080×1080» recortado al pasar el ratón por una tarjeta estrecha | bajo | 2026-12-13 |
| D73 | Parpadeo de la lista de documentos al guardar plantilla de guías | bajo | 2026-12-13 |
| D74 | Miniatura de diseño carga capas al entrar en pantalla | bajo | 2026-12-13 |
| D75 | Copiar imagen del documento sin comando del agente | bajo | 2026-12-13 |

### Interfaz por espacios (GUI) · [detalle](pendientes-gui.md)

Abiertos: **B4 (`ExportPanel`)** esperando maqueta, **unificación de presets de tamaño con categorías (`Share / Print / Work / Apps`)** entre `Edit pages`, `DocumentMenu` y `ExportPanel`, la tarjeta «Plan … Revised» enorme (alta, 2026-10-16), el «error al seleccionar varias» salidas (sin reproducir), textos propios de `PlanCard.tsx`/`offline.ts` aparte del cierre de idioma EN/ES, pruebas pendientes en navegador (2026-10-15 a 18), decisiones menores de Home/Create/Studio y el plan de 4 bloques de la persona entusiasta (2026-10-17).
