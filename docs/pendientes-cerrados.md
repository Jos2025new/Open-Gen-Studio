# Pendientes cerrados

Lo que salió de las listas abiertas ([índice](pendientes.md)). Una línea por ítem: qué era, cómo se cerró y la evidencia. Nada se borra: si una línea resulta falsa, se reabre en la lista que le toca. Revisión del 2026-10-22 (rama `task/workflow-ask-first`, `c034614`).

Cierres hechos en la revisión del 2026-10-22 llevan **[rev]**; los demás se movieron tal cual estaban marcados `[x]`.

## Cerrado en `106` (`task/studio-icons-sidebar`, 2026-12-24)

- **Studio `Recents` + `Browse`, poda de `Sparkles`, `DesignerIcon` / `Nodes` y `SidebarNav` configurable (`106`):** filas de `Recents` sin checkboxes/iconos sueltos fuera de `Manage → Select` ni columnas huérfanas `— — — 4 —`; `pathBar` de `Browse` alineado verticalmente; poda completa de los 31 `Sparkles` clichés en chrome UI; `Canvas` → `Nodes` (`Network`) y `Designer` con SVG propio de regla en D + lápiz (`DesignerIcon`); y barra lateral izquierda configurable por drag & drop + popover `Customize sidebar` (con subir/bajar por teclado/táctil y reset). Evidencia: `tests/adversarial-studio-icons-sidebar.test.tsx` (`10/10`), auditoría Neon (`FUSIONABLE CON AJUSTES` aplicados), capturas Desktop/Móvil (`0` errores de consola), detalle en [106](history/106-studio-icons-sidebar.md).

## Cerrado en `105` (`task/export-pro-designer`, 2026-12-24)

- **Export Pro (`PNG/TIFF 16-bit`, `TIFF CMYK`, `EXR`, `AVIF`, `PDF/X-4`), `Transform & Page` y verificación sandbox (`105`):** soporte de `Pages`/`Drawing`/`Selection`/`Layer` + `Size`/`Scales`/`DPI` en alta precisión raster, techo `512 MiB` con buffer único en `/x/io/encode`, compresión TIFF configurable (`none/lzw/deflate`, `+ jpeg/quality` solo en `tiff-cmyk`), chunk `pHYs` real en PNG 8/16-bit (`server/pngPhys.mjs`), `xres/yres` directo en TIFF sin corromper CMYK/FOGRA39, soporte `FX` con aviso explícito, `bleedMm`/`cropMarks` en `PDF/X-4`, limpieza de duplicados en `ExportPanel` + pulido `NewDocumentDialog` (`Escape`/ancho `is-xs`), y split de `Transform & Page` en `Page & crop` (`transform`), `Guides & rulers` (`guides`) y `Align` en `Properties` (`props`).
- **C0 · Indicador «Connected» con servidor caído (verificado en vivo `dev:sandbox`, 2026-12-24):** al detener `127.0.0.1:5183` y editar, TopBar cambia a `Save error` (`Error saving · Disk copy pending`) y `Studio menu` avisa que el servidor local no es alcanzable (`0` `console.error`).
- **D43 · Reconstrucción exacta de curvas / booleanas (verificado en `dev:sandbox`, 2026-12-24):** `Union` y menú de formas verificados visualmente sin artefactos ni errores.
- **D61 · Modelo de objetos, exportación SVG y PDF con transparencia (verificado en `dev:sandbox`, 2026-12-24):** exportación SVG de objeto seleccionado y vista previa PDF con transparencia + FX Glow verificados en navegador.
- **Recorrido visual `New Document` (`Create`):** verificado `Simple | Advance`, `Templates`, `Library`, popups, `Escape` y ancho de `Gap (px)` en desktop y móvil. Evidencia: `tests/adversarial-export-pro-designer.test.tsx` (`16/16`), auditoría externa Neon (`FUSIONABLE CON AJUSTES` → ajustes en `43f6db85`/`530435e8`), detalle en [105](history/105-export-pro-designer-sandbox.md).

## Cerrado en `104` (`main` `769e7e0b`, 2026-12-24)

- **Micro-ola UX Quick Wins (`task/ux-quick-wins`, `769e7e0b`):** QW1 desambiguación a11y `"Control center"` → `"Studio menu"` / `"Prompt options"`, QW2 orden `Size → Opacity → Color (+ Texture)` en `BrushSettings.tsx`, QW3 poda `45vh` muerta en `designer.css:5`, QW4 `VideoDirectorBar` (`Swap ⇄`, `Extract last frame ($0)` con guardas `mountedRef`/`extractingRef`, slots cuadrados con etiqueta arriba y `Camera move` plegable), QW5 `COMMAND_SHORTCUTS` 1:1 + iconos semánticos (`Undo2`/`Redo2`/`Copy`/`ClipboardCopy`/`Group`/`Ungroup`/`Layers`) en `CommandPalette`. Evidencia: auditoría Neon (`FUSIONABLE SÍ`), `tests/adversarial-ux-quick-wins.test.tsx` (`17/17`), capturas ANTES/DESPUÉS Desktop/Móvil, `npm test` full (`22/22` + `939/939` suites, `6721` passed, `0` fallos). Detalle en [104](history/104-ux-quick-wins.md).

## Cerrado en `103` (`main` `42ba01c4`, 2026-12-24)

- **B4 (`ExportPanel` `Simple | Advance`) y New Document / Presets unificados (`5db1cf81`, `task/new-doc-presets`):** `NewDocumentDialog` (`Simple | Advance`), rediseño completo de `ExportPanel` (`ExportSimpleTab`/`ExportAdvanceTab`/`ExportAdvanceBlocks`, `whole-objects` con pasteboard/preview/escala/`Name`/PDF), `pagePresets` categorizados (`Share / Print / Work / Apps`) compartidos con `PageEditOverlay`/`DocPageActions`, A4 a `300 dpi` con guarda `8192 px` y retirada de componentes legacy. Evidencia: `npm run check` 22/22, `268/268` tests + `npm test` full + auditoría Helium (`FUSIONABLE SÍ`), detalle en [103](history/103-new-doc-presets-import-zip-ux-next-close.md).
- **F5 · Importar `.zip` de datos + exportación `fflate` (`42ba01c4`, `task/import-zip`):** `POST /x/store/import` en `server/store-import.js` (anti *zip-slip*, symlinks, límites *zip-bomb*, validación estructural, preservación de `keys.json`, respaldo previo `data.bak-*` y rollback), UI `Import ZIP` con confirmación en `DataSummary.tsx`, y migración de `handleExport` (`server/store-admin.js`) a `fflate` sin binario `zip` externo. Evidencia: `tests/store-import-zip.test.ts`, `tests/data-summary-import.test.tsx`, prueba en vivo `SHA-256` bit a bit e inspección visual Desktop/Móvil (`127.0.0.1:5183`), detalle en [103](history/103-new-doc-presets-import-zip-ux-next-close.md).
- **Cierre histórico de `docs/ux-next/` (2026-12-24):** re-diagnóstico Helium + Neon; Olas 0–3 ya integradas en `main`, `Simple ↔ Studio` / 4 Personas / `ContextualActionStrip` descartados, y extracción de 5 *quick wins* KISS. Evidencia: [103](history/103-new-doc-presets-import-zip-ux-next-close.md) y [ux-next/README.md](ux-next/README.md).

## Cerrado en `main` `244f57e3` (UI7 visual, `Pages` y TopBar sobria, 2026-12-21)

- **UI7 Visual + Panel `Pages` estilo InDesign + TopBar sobria (`244f57e3`):** corregidos 7 bugs visuales del Designer, añadido módulo `Pages` en rail derecho, cabeceras estilo Canva, propagación de TopBar y `ToolDock` a tablet/desktop, `ThumbQuickRail` (`draw-only`/grip/cierre), paneles `Create`/`Chat` portaleados y plegables, menú `Edit` compacto (`Object/Layer/Page`) y `Edit pages` con presets + `Scale content` vectorial. Evidencia: `tests/designer-ui7-fixes.test.tsx`, `tests/adversarial-designer-ui7.test.tsx`.

## Cerrado en `5e0d6dd0` (UX, contraste C11 y Designer D32/D51/D77–D80)

- **Idioma mezclado EN/ES en UI visible (`5e0d6dd0`):** unificados `Reusar` → `Reuse`, `Lightbox`, `SketchEditor`, `QuestionsCard`, `StopFollowing`, `ImproveShotButton`, `SettingsCard`, `draftFirst`/`draftActions`, `assetRevisions` (`'Saved'`) y `procedure.ts` (`AUTOMATION_POLICY`); quedan aparte los textos propios de `PlanCard.tsx` y `offline.ts`. Evidencia: `tests/ux-23-fixes.test.ts` y sandbox.
- **`ToolsPanel` descripciones técnicas (`params.*`) (`5e0d6dd0`):** textos para usuario separados en `ops.ts` (`agentNote`) y `procedure.ts`. Evidencia: `tests/ux-23-fixes.test.ts` y sandbox.
- **`BackToWorkspace` desde `Create → Tools` (`5e0d6dd0`):** restaura el espacio al volver desde Home vía `spaceUi.ts` (`homeReturn`) + `TopBar.tsx` (`leaveHome`). Evidencia: `tests/ux-23-fixes.test.ts` y sandbox.
- **C11 · Contraste de `--text-4` WCAG AA (`5e0d6dd0`):** `tokens.css` `>= 4.5:1` sobre `--bg`, `--surface` y `--bg-canvas` en los 5 temas (`--surface-2` queda en `3.97–4.29:1` para no alterar `--text-3`). Evidencia: `tests/theme-tokens.test.ts`.
- **D32 · Slider `Size` Lineart = 1 Undo (`5e0d6dd0`):** `useHistoryDrag` en `StrokeEditBar.tsx`, `StrokeStyleFields.tsx` e `InlineControls.tsx`. Evidencia: código y sandbox.
- **D51 · Franja muerta del dock inferior / cursor congelado (`5e0d6dd0`):** corregido en `tool-dock.css`. Evidencia: `tests/designer-block24-fixes.test.tsx` y sandbox.
- **D77–D80 · Carreras async, máscaras y exportación (`5e0d6dd0`):** validación post-`await` en `replaceWithAsset`/`flattenLayers`/`placeAboveLayer`, `tidyClips` en edición de nodos, exportar selección con `clipBy` sin inflar `box`, y clamp de `doc.width`/`doc.height` en `sanitizePages`. Evidencia: `tests/designer-d77-d80.test.ts`.

## Cerrado en `100` (`a24c9045`) y consolidados en `main`

- **Pestaña `Projects` en Home (`a24c9045`):** integrada en Studio (`Recents | Projects | Browse`, `HomeView.tsx`, `src/store/projects.ts`).
- **Tarjeta `Studio` vacía en Home:** superada (`HomeView.tsx` ya solo muestra `Canvas`, `Designer`, `Projects`).
- **Teclas de herramienta y borrado de capas (`designerKeys.ts`):** arreglado y cubierto en `tests/designer-keys.test.ts`.
- **D33 · Undo tras borrar trazo Lineart:** cerrado (no reproducido en sandbox sobre `a24c9045`; conserva selección y barra).
- **D46 · `raster.ts` bajo 30 KB:** cerrado (`21.8 KB` en `main`).
- **D76 · PDF/X-4 multipágina (`task/b4-export`):** `exportDocToPdfX4` (`src/engine/color/pdfx4.ts`) con `allPages`/`pageId`, cajas por página y `designer.export.pdfx4`; verificado con `inkcov`/`pdfinfo` en `tests/color-pdfx4.test.ts`.
- **D62–D70 · 9 bugs adversariales del Designer (`061`):** corregidos y validados (`tests/adv-seleccion.test.ts`, `tests/adv-grupos.test.ts`, `tests/adv-svg.test.ts`, `tests/adv-pdf.test.ts`; detalle en [061](history/061-2026-11-W46-cierre.md)).
- **Agente (`A1`, `A2`, `A5`, `A19`, `A12 ctx.userText`, `A25–A28`):**
  - **A1:** Auto sin tarjeta (`autoSettings.ts` + `tests/a1-confirm-repeat.test.ts`; solo verificación con LLM real si se desea).
  - **A2:** etiqueta de proveedor veraz vía `shownProvider` (`types.ts`, `GenerationCard.tsx`, `ranFacts.ts`, `tests/credit.test.ts`).
  - **A5:** corte en bucle de plan roto (`proposePlanCall.ts` `stopRepeated`, `tests/broken-plan-repeat.test.ts`).
  - **A19:** «casa» vs personaje (`fit.ts` + `tests/agent-fit.test.ts`).
  - **A12 (bug `ctx.userText`):** resuelto en código (sin callers); queda solo verificación de `agent-baseline.mjs` con LLM real.
  - **A25–A28 (2026-10-27):** cerrados en [054](history/054-2026-10-W44.md) (reescritura al ajustar prompt, divisor de Studio, ancho de popovers del plan y respuesta marcada desde tarjeta de ajustes).

## Cerrado en `task/designer-menus` (2026-12-13; HEAD `d66d2fa3`; detalle en [089](history/089-2026-12-W50-designer-menus.md))

- **Menús del Designer sin hacer** (el Designer no tenía clic derecho general, ver [menus-contextuales](designer-controles/menus-contextuales.md)): menú del objeto (`90515c2a`), menú de reglas y guías (`b65820ef`) e iconos de página (`de0b2524`). Evidencia: `tests/object-menu.test.ts`, `tests/guide-at.test.ts`, `tests/doc-pages.test.ts`, tres tests adversariales; capturas antes/después y pasada de usuario nuevo.
- **D36 (resto) · Shape Builder:** rehecho y con formas de varias capas (`55919609`, `tests/shape-builder-set.test.ts`); queda D40 para las booleanas entre capas.
- **Recorte, cuchillo, plantillas, paletas y miniaturas de la Library** (`da8fa112`, `55919609`, `fa5432ce`, `4cd13039`, `cc6b9d0a`, `815ef8ed`): funciones nuevas con comando del agente (`255a8e17`, ADR 0030).
- **Salir de la edición de nodos con un clic en espacio vacío** (`bbf19511`, `tests/node-edit-exit.test.ts`).

## Cerrado en `task/guardado-rapido` (2026-12-12; fusión `c643bfb9`; detalle en [088](history/088-2026-12-W50-guardado-fuera-del-hilo.md))

- **Guardado al soltar con 10k objetos** (nota 19 de [render-estado](render-estado.md)): IndexedDB y el cuerpo del commit al disco en un worker, texto reutilizado por objeto y auditoría KISS/YAGNI. Medido en la app: bloqueo al soltar 484-508 ms → 0 ms.

## Cerrado en `task/ola0` (2026-12-08; commits `879c0a19`, `800882c0`, `a0069812`; detalle en [083](history/083-2026-12-W50-ola0-persistencia-cli.md))

- **Ola 0 · `HTTP 400 /x/store/v2/commit` (`Save error` / `Disk copy pending`) y carreras `.tmp.*` en CLI:** `server/store-v2.js` acepta commits `delta` de `disk.setCommit` conservando `state.json`/`store-v2/HEAD.json` y todos los contratos protegidos (`baseAt` 409, `possible-loss`, `keep`, `backups/`, `commitId`/`retryOf`, `looksLost` contra `state.json` en migración, `Object.hasOwn(sessions, id)`), `server/sqlite/delta-client.mjs` envía ventana completa `spendLog` y orden completo tras commit sin confirmar, `server/sqlite/store-b-helpers.js` acepta `libraryIds` sintéticos (`#0`/`id#2`) en colecciones no-sesión, `server/external-cli-artifacts.mjs` espera `'close'` del `WriteStream` antes de `rmSync` y aborta subidas activas en `close()`/`error`, y se endurecieron `developEngine.ts` (`rev`/`sourceHash` tras `await`) y `CanvasSize.tsx` (`bgEdit` + `ratio`). Evidencia: auditoría GPT 6.2 Sol corroborada `9/9` por Neon externo (`8/9` reparados; `P3` anotado como preexistente de ADR 0014, superado por SQLite), `check-all.mjs` **22/22 PASS**, `tests/store-v2-delta.test.ts`, **16/16** suites protegidas/CLI/develop (`164/164` PASS) y **3×** estrés CLI (`24/24` PASS).

## Cerrado en `task/ux-f1` (fusionado en `main` `bc5ae443`, 2026-12-07; detalle en [082](history/082-2026-12-W49-ux-f1-bloques-ab-packs-movil.md))

- **Bloque A (`A1–A4`) y Bloque B (`B1–B3`) + Packs 1–4 de KISS/escalabilidad:** `Fit width`/cámara en `fitView.ts` + `ZoomPill.tsx` (`stageViewBus.ts`), previsualización/confirmación inline en `Trim to content` (`measureTrimBox` + `trimRasterKey` en `canvasSize.ts`/`CanvasSize.tsx`), `<Frame />` en `Page & background`, anclaje `Export…` según origen, `Document ▾` con `Import`, `[☰•]` `Status`/`This session`, `Guides & rulers` en 3 puntos (`--active-bg` ADR 0024), throttle real de `100 ms` en `NavigatorModule.tsx`, bus unificado `inspectorBus.ts` (sin `setTimeout(0)` ni eventos `ogs:*` huérfanos), fallback móvil en `LayersPanel.tsx`. Evidencia: `check-all.mjs` **22/22 PASS**, `tests/designer-guides-zoom.test.ts`, `tests/adversarial-packs-1-4.test.ts` (`14/14`), `tests/topbar-minimal.test.ts`.
- **Correcciones de regresiones GPT/D23 y maquetación móvil `375 px`:** aislamiento `DesignerChatImport` en `DesignerWorkspace.tsx` (sin quedar obsoleto ante cambios de `feed`), `designerClipboard.ts` `Ctrl+X` seguro con capa/selección/rev y compatibilidad con documentos desacoplados (`D23`), `trimRasterKey`, más ajuste responsive móvil de `ImportFromChat.tsx`/`responsive-touch.css` (ocultación de `.tool-help`/`.stage-hint.subtle` y scroll `block: 'start'` en `PanelExtraModules.tsx`). Evidencia: `tests/adversarial-gpt-regressions.test.ts` (`6/6`), `tests/designer-audit-d23-d28.test.ts` (`14/14`), `8/8` suites / `77/77` tests PASS y captura visual en `dev:sandbox` (`1440×900` y `375×812`, `0 pageerror`).

## Cerrado en `task/ux-f1` (2026-12-06, fusionado en `main` en `bc5ae443`; detalle en [081](history/081-2026-12-W49-ux-f1.md))

- **Studio estrecho (≤768 px) y ergonomía móvil/tablet:** `StudioMobileTabs` (`Chat | Board`), `MobileBottomSheet` en 1 fila (`50px`), `Sidebar` oculto en móvil, `ThumbQuickRail` Zurdo/Diestro, gestos táctiles con rechazo de palma y `fitView` exacto en tablet (`tests/f1-mobile-tablet.test.ts`, `tests/fit-view.test.ts`).
- **Tira contextual, Photo Develop universal, `Live crop (C)`, Bézier (`P`), Vídeo/Audio:** `ContextualActionStrip` (excluida de Studio embebido), revelado no destructivo `OGSR` en `blobDb` (arriba en `Properties` con `Before / After (\)` operativo en capas bloqueadas), `CropOverlay`, Pluma Bézier, `New document…` `px/mm/in`, `Color` `Fill·Stroke·Brush`, `VideoDirectorBar`, `Audio` unificado y recorte local WAV (`$0`). Evidencia en [08-matriz-cierre-37.md](ux-next/08-matriz-cierre-37.md) y `tests/ux-f1-audit-regressions.test.ts`.

## Cerrado el 2026-11-01 (rama `task/gui-compact`)

- **Tecla en el tooltip de la caja, franja con selección y Properties al elegir** (commit `ce97e87c`): los tooltips de variantes leen la tecla de `DESIGN_TOOL_KEYS` («Brush  B»); con Edit y selección real la tira aparece sin tarjeta; con Edit, una selección real nueva (objetos o varias capas) abre Properties y Layers se queda; cortar o borrar sin efecto no deja paso de deshacer (`6e054662`). Evidencia: código `ToolDock.tsx`, `usePropsOnPick.ts`; tests `tests/tool-dock-strip-and-keys.test.ts`, `tests/designer-props-on-pick.test.ts`. Prueba visual: no hecha. Detalle en [toolbox-dock](designer-controles/toolbox-dock.md) y [capas](designer-controles/capas.md).
- **Modos de edición de nodos** (commits `59e77856` y `025cacba`): barra con palabras Move, Bend, Cut, Erase y Lasso; menú Más con las operaciones de nodos; Done. Cut corta en un punto o a lo largo de una línea, Erase borra con un radio ajustable en un solo deshacer, y Lasso selecciona nodos. Los algoritmos siguen a figcraft (MIT OR Apache-2.0), portados. Evidencia: tests `tests/node-edit-mode.test.ts`, `tests/path-cut-erase-lasso.test.ts`, `tests/path-node-tools.test.ts`; E2E `tests-e2e/path-nodes.spec.ts` sin ejecutar contra el sandbox. Prueba visual del gesto: no hecha. Detalle en [nodos-modos](designer-controles/nodos-modos.md).
- **D36 · Constructor de formas y booleanas** (hueco de figcraft; cerrado con prueba visual pendiente): Union, Subtract, Intersect, Exclude y Divide en la tira, con Ctrl+Alt+U, S, I y E; Shape Builder con Shift+M; motor Clipper2 (BSL-1.0, aprobado el 2026-11-01) con ajuste de curvas de Schneider (1990). Commits `5778b426`, `a341e124` y `d2ba3496`. Evidencia: `tests/shape-boolean.test.ts`, `tests/path-boolean.test.ts`, `tests/curve-fit.test.ts`. Prueba visual: no hecha. Quedan Trim, Merge, Crop y las booleanas entre capas, en D39 y D40. Detalle en [booleanas](designer-controles/booleanas.md) y [ADR 0026](decisions/0026-motor-booleano.md).

## Cerrado el 2026-10-31 (rama `task/gui-compact`)

- **Atajos del tablero con el foco en el chat** (antes en [pendientes-gui](pendientes-gui.md)): edición de nodos, nudos de forma, teclas del Designer y su portapapeles pasan por un único filtro, `src/components/designer/boardKey.ts`; con el foco en el panel de conversación, el hilo o la columna del chat no actúan sobre el lienzo. Evidencia: `tests/board-key.test.ts` (código y jsdom; sin prueba visual).

## Cierre de la sesión del 2026-10-29 (detalle en [055](history/055-2026-10-W44.md))

- **Mapas y regla de consulta:** actualizados e integrados en `task/workflow-ask-first` (`d8b3869`); consultar los `huecos.md` para lo que sigue abierto. El comprobador de enlaces no demuestra accesibilidad ni comportamiento.
- **Sesión de confirmación y conexiones sin salida:** trabajo interrumpido integrado y completado con pruebas (`543035c`); la comprobación visual pendiente está en C17 y la sospecha del pase en C18. No se declara cerrada la verificación en pantalla.
- **Integración y limpieza de ramas locales:** `task/workflow-ask-first` avanzó a `d8b3869`; quedaron tres ramas locales y se verificaron los respaldos antes de retirar las demás. La integración en la app y el remoto siguen en G2 y G8.
- **Capturas de Designer:** 32 preservadas en `.sandbox/capturas/` de `ask-first` y en el ZIP; referencias actualizadas en `9899443`. Son archivos ignorados por Git.

## Hechos el 2026-10-23 (detalle y commits en [050](history/050-2026-10-W43.md))

- **B10** precio del plan con el modelo enviado (`43203ea`, `tests/plan-price-variant.test.ts`), más el margen de precio del usuario (`5eaa8ec`).
- **B11** crédito compara el coste del trabajo (`6ff43fe`, `tests/credit.test.ts`).
- **B12** E1-01 (`1b78aa1`), E3-01 exacto y E2-01 reutilización en Auto (`a047c82`, `bc21a37`).
- **A24** resultado por conexión en Nodes (`33447d2`) y puertos por resultado (`55f31d4`, `tests/node-link-result.test.ts`).
- **D19–D22** (`912d48f`, `f734a40`, `8287a66`, `daeb56c`, `tests/designer-layer-fixes.test.ts`) y **D23–D28** (`tests/designer-audit-d23-d28.test.ts`).
- **Frenos de Nodes con su motivo** (`07f535c`).
- **Auditoría del Designer** (detalle en [051](history/051-2026-10-W43.md)): Keep Opacity (`19499ef`, `tests/keep-opacity-lock.test.ts`), textura y sellos (`b14c7f7`, `3c6c719`), Trim (`aacb89b`), exportación SVG/PDF (`ebb7358`), selección por forma (`4906746`), **D30** capa ilegible sin sobrescribir (`b72412e`, `b19b84a`, `tests/raster-unreadable.test.ts`) y presión simulada por velocidad (`3481b33`, `tests/simulated-pressure-rate.test.ts`).
- Pendiente de prueba en el sandbox: ver [pendientes](pendientes.md), punto 3.

## Hechos: cerrados en la revisión del 2026-10-22 [rev]

- **C5 · `source-map-js` (alta)** (de pendientes-sistema y [problemas conocidos](problemas-conocidos-2026-10-18.md)). Hecho el 2026-10-22 al consolidar ramas: `eea511d` traído como `46045ae` (lockfile a 1.2.2); `npm test` pasa.
- **Deshacer y rehacer conservan el modo de pintura** (rama `task/paintmode-undo`, nunca integrada). Hecho el 2026-10-22: `0cc41bd` traído como `ef77935`, con `tests/paint-mode-history.test.ts` y el contrato `paint-mode`.
- **Fusión de `task/gui-cohesion`** (de pendientes-gui). Hecho: `e618fae` es ancestro de `HEAD` (`git merge-base --is-ancestor e618fae HEAD`). Solo en esta línea: la rama de la app real, `task/agent-forcing`, no lo contiene (ver B2 en [pendientes-agente](pendientes-agente.md)).
- **`task/save-guard` sin fusionar** y **«se perdió todo al recargar tras parar el servidor»** (de [problemas conocidos](problemas-conocidos-2026-10-18.md)). Hecho: la rama es ancestro de `HEAD`; commits `ef55688`, `cd4224f`, `7d153fd`, `bb58598`; pruebas `save-guard-server`, `save-guard-client`, `save-guard-banner` y `save-guard-review`. La fase 2 sigue abierta (C1).
- **Guardar cada sesión por separado** (ADR 0014, Designer segunda parte). Hecho: formato 2 en `server/store-v2.js` (`1e21299` y anteriores), `tests/store-v2.test.ts`; ADR 0014 aprobado el 2026-10-12. Queda la atomicidad (C1).
- **Sonda de la brocha** (Designer segunda parte). Hecho: dominio `raster` (`live`, `compose`, `restore`) en [depuracion](depuracion.md); contrato `trace-probes` (`1837bd5`). La sonda del guardado no existe (sigue en D14).
- **Hoja de 6 ángulos necesita `grid_split` 2×3** (019, punto 37). Hecho: `2387559` (el normalizador ajusta los parámetros desde la petición); ya anotado en 020, punto 21.
- **Conectar el disparo al runtime** (019, punto 35). Superado: 020, puntos 15 a 23; hoy el disparo solo añade dos líneas a la petición y no hay `tool_choice`.
- **Fusión de `task/agent-direct` y `task/agent-triggers`** (019, punto 40). Superado por la purga del 2026-10-09: una sola rama, ver «Purga» más abajo.
- **Un chequeo de tamaño que cubra el código** (019, punto 45). Hecho: `scripts/check-sizes.mjs`; hoy `npm test` lo corre y dice «11 over 30000 bytes held at their baseline».
- **Decidir si las operaciones confirman modelo** y **Fusionar `task/agent-forcing` en `task/modelo-general`** (021 y pendientes). Superado por ADR 0009 / `454d721` y por la rama única.
- **Auto: un plan de coste 0 empieza sin aprobación** (021, `runtime.ts:602`). Obsoleto: es regla escrita del agente («may run a free plan in Auto under its existing spending policy», `context.ts`). Si el usuario quiere cambiarla, es una decisión nueva.
- **«La barra del Designer no cabe y oculta el botón de la Regla»** (023, punto 3). Obsoleto: 024 y `34d031f` corrigen la línea como falsa (la tecla K y el botón existen).
- **Referencia de «13 archivos de más de 30 KB»**. Cifra desactualizada: hoy son 11 (`check-sizes`); el ítem sigue abierto como C9.
- **Error 413 al enviar referencias pesadas a NanoGPT** y **registro de lo enviado con medidas falsas** (049). Hecho en `c034614`: `src/engine/providers/bodyBudget.ts`, `redact` en `src/lib/debug.ts`; pruebas `tests/nanogpt-body-budget.test.ts` y `tests/debug-info.test.ts`. Sin verificar con el proveedor real (A9).
- **Resultados de NanoGPT no se guardan (relay 403)** (048). Hecho en esta línea: `0bbb986`, `05ba71e`, `9b26f69`, `976d81e`; prueba `media-relay-hosts`. Falta llevarlo a la app real (B2).
- **Cinco normas de la sesión house party (ADR 0025 A a G)**. Hechas con pruebas que fallan sin el cambio: `121ba60`, `72329e3`, `504a7f8`, `9a0553f`, `f5ad0d2`, `e5c7d53`, `143fef4` a `09e45bc`. Sin verificar en pantalla (A4).

## Hechos: marcados `[x]` en la lista anterior

- **Velocidad primero** («una interfaz que vaya lenta conforme más se usa deja la app inviable»). Decisión del usuario, 2026-10-09; vigente.
- **Anotar con fecha qué cambio probó el usuario.** Decisión del usuario, 2026-10-09 (precedente en [depuracion](depuracion.md)).
- **Brocha y panel del Designer** (orden, avanzados ocultos, aviso de presión, extremos finos, un motor). Probado y aprobado por el usuario, 2026-10-09. Antes de tocar el Designer o la exportación, tabla «Qué revisar a futuro» de [022](history/022-2026-10-W41.md).
- **Conflictos entre ramas: rige lo más nuevo; una sola rama.** Usuario, 2026-10-09.
- **Calidad por defecto = resolución media** (`mediumResolution`). Usuario, 2026-10-08.
- **Operaciones con modelo de imagen confirman su modelo** (Auto una vez por sesión, Guided cada petición, Direct usa el compositor). `454d721`, ADR 0009; usuario, 2026-10-08.
- **Fusionar `task/agent-forcing` en `task/modelo-general`.** Superado el 2026-10-09: rama única; `task/modelo-general` se borró en la purga. [fusion-agent-forcing](fusion-agent-forcing.md).
- **Registro de rendimiento para sesiones de prueba** (ADR 0012). Aprobado; apagado por defecto. Usuario, 2026-10-08.
- **Sondas y exportación del Designer (plan 1).** 2026-10-09, Astra; `eb2c7f4`, `c19fdf3`, `4e53d5d`, `722564a`; 1029 tests y sandbox (PNG real 256×128 con FX; 8K con canvas doble).
- **Regresión de exportación 8192×8192 sin FX (plan 1b).** Hecho el 2026-10-10: `npm test` 1067, PNG real de 8192×8192 en 1,1 s, rechazo con FX.
- **Niveles y curvas en la capa de filtros.** 2026-10-10, `d4c0abe` (tabla de 256 entradas, vista y SVG iguales; `fx-render.test.ts`).
- **Reglas de trazo recta y elipse; regla de perspectiva.** 2026-10-10, `d7c2099` y `64ed610`; `stroke-ruler.test.ts`, `npm run tools:check`.
- **Margen del ajuste a pantalla.** Hecho el 2026-10-10.
- **Documentos de investigación de otra sesión (ibisPaint, VectorCraft, SmartTracer).** Descartados por el usuario, 2026-10-09; nunca tuvieron commit.
- **Una sola revisión candidata.** Hecho el 2026-10-09 con la purga (más abajo).
- **Primer paso de la caché de FX del editor** (capas con FX «layer»). 2026-10-09, rama `task/rendimiento`; `fx-render.test.ts` (los dos casos clave fallan sin la caché). El resto sigue en D5.
- **Guardado más ligero** (solo se serializa lo que cambió): 131 ms → 24 ms; `persist-json.test.ts`. 2026-10-09.
- **Designer lento al pintar.** 2026-10-09, `task/rendimiento` (caché de FX y guardado); sin medir en el navegador del usuario; la brocha raster se rehízo después (ver D14).
- **Brocha de PaintTool SAI y campos unificados** (ADR 0013). 2026-10-09, `aebf8de`; `brush:check` 7/7; probado por el usuario. Falta la mezcla húmeda (D2).
- **Purga de ramas y carpetas.** 2026-10-09, a petición del usuario; solo lo contenido en `task/agent-forcing` (`merge-base --is-ancestor`). Quedaron `main`, `task/agent-forcing` y la rama de la app real.
- **Sondas y exportación FX corregidas; plan del Designer documentado.** 2026-10-09, Astra; cinco commits (`eb2c7f4`, `c19fdf3`, `4e53d5d`, `722564a`, `6f0d846`), guardados en `9359c85`.
- **Generar voz y efectos de sonido.** 2026-10-08, `tests/nanogpt-speech.test.ts` (10 casos con proveedor simulado). Modelos y precios en el [catálogo](catalogo-voz-y-efectos.md). La prueba con gasto real sigue en B7.
- **Tests fiables con carga** (ADR 0010). 2026-10-08: 4 de 4 ejecuciones sin fallos con carga 25 a 39. Los fallos intermitentes que aparecieron después siguen en C8.
- **Exportar los datos en un `.zip`.** 2026-10-08, real: `/x/store/export`, claves vaciadas. Sin test automático. Importarlo sigue en F5.
- **Precio exacto de Atlas antes de generar** (`src/engine/quotes.ts`). 2026-10-08, real y `quotes.test.ts`; el usuario confirmó que funciona.
- **3D y Designer (P1 a P9)**: cuatro modelos 3D, visor, exportación PDF/SVG, lineart editable, pinceles con textura. 2026-10-08; 22 tests; visor probado por el usuario.
- **Banco del agente, antes y después (R0d/R8).** Ejecutado por el usuario en otras sesiones; `bench/2026-10-01-3273c0a.json`, [comparación](nanogpt-price-comparison.md), [expansión 2](nanogpt-price-expansion-2.md).
- **Nodos: Delete segment y soldar con Shift+J.** 2026-10-12; 9 casos puros y 2 e2e que fallan sin la operación. [plan](plan-edicion-formas.md).
- **e2e de presión simulada y regla de trazo** (fallaban por el pincel guardado en el sandbox). 2026-10-11; los tests fijan el pincel que miden.
- **Rendimiento raster medido** (50 trazos, 1080p 235 → 9,1 ms; 4K 794 → 49,6 ms). 2026-10-11; [raster-pruebas](raster-pruebas.md).
- **Formas: nodos esquina/suave/simétrico, añadir nodo con doble clic, borrar el elegido.** 2026-10-11; `21e99ea`, `5dce5ee`, `846888e`; 1126 tests y 10 e2e.
- **Opacidad y fusión de capa iguales en lienzo y SVG.** 2026-10-11, `ed4fc5d`; 7 casos e2e (0 píxeles > 8/255).
- **Formas al estilo de Inkscape** (Rx/Ry, trazo, blur, Convert to path). 2026-10-11, `523dd35` a `2949201`; 1119 tests; [024](history/024-2026-10-W41.md).
- **Importar SVG de Inkscape** (carpetas, capas, formas editables). 2026-10-13, `6278ed4`; la prueba con un archivo real sigue en D13.
