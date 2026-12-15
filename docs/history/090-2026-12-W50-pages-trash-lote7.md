# 090 · Designer: Pages (lienzo infinito), Papelera, Lotes 7–8, Auditoría y KISS en `task/designer-menus` (2026-12-13)

Continuación y cierre de [089](089-2026-12-W50-designer-menus.md) en el worktree `ogs-designer-menus/`, rama **`task/designer-menus`** (sin fusionar en `main` ni `push`). Base de sesión: `4ff509cc` (entrega previa de Opus). No se tocó `ogs-merge/`, `Open_Gen_Studio/`, `data/` ni ningún archivo de [persistencia protegida](../persistencia-protegida.md).

## 1. Commits de esta sesión (sobre `4ff509cc`)

| # | SHA | Scope | Resumen |
|---:|---|---|---|
| 1 | `1bdf41d4` | Pages | Modelo Inkscape (`Page`, `page1?`, `pages?`, `activePageId?`), operaciones puras y undo en 1 paso |
| 2 | `49ba16c4` | Pages | Render infinito por viewport (`renderInfinite.ts`, `renderBlend.ts`), sombra 2 pasos, toggles, `fitBoxView` (sin uso: ningún llamador), Navigator multi-página (sin contenido ni mismo origen hasta la ronda 3 A) |
| 3 | `2a97a897` | Pages | Exportación unificada (`pagesExport.ts`) e interop SVG (`<inkscape:page>` y artboards de Illustrator en `pagesSvg.ts`) |
| 4 | `02f5c520` | Pages | `PagesStrip.tsx`, `DocPageActions.tsx`, snap/reglas/alineación multi-página y 10 comandos `designer.page.*` |
| 5 | `a85c99d6` | Papelera | `trashedAt?` / `trashedDocs?`, soft-delete, restaurar, purgar y vaciar en `DocumentPicker.tsx` |
| 6 | `9c8458aa` | Lote 7 | Pathfinder `trim`, `minusBack`, `crop`, `outline`, `divideObjectsBelow` y máscara inversa (`clipInverted`) |
| 7 | `3be34e0b` | Lote 7 | Importación de paletas (`.gpl`, `.json`, `.txt`/`.hex`) y vista previa/aplicación de recoloreo (`paletteRecolor.ts`) |
| 8 | `c85c0f1b` | Lote 7 | Cuadrículas de columnas/filas (`LayoutGrid`), cuadrícula por documento (`doc.grid`), color de guías y guías desde objeto (`layoutGrid.ts`) |
| 9 | `d31b3446` | Portapapeles | `pasteSvgText` preserva opacidad/blend/oculto/grupos; `copyStyle`/`pasteStyle` añade parte `'text'` |
| 10 | `3274057c` | Lote 9 | Tests de UI (`designer-pages-ui.test.tsx`), historial `090`, eliminación del borrador temporal, limpieza de `dead-exports` y `map.md` |
| 11 | `c68b8825` | Fixes tests | Selector estable `EMPTY_DOCS` en `DocumentPicker.tsx`, acciones de Papelera en `DESIGNER_ACTIONS`, conteos `114/115` y hash de esquema |
| 12 | `a4f65c54` | UI restante | `PageEditOverlay.tsx` (arrastrar/redimensionar páginas), `PagesExportSection.tsx`, Import/Recolor en `PalettePanel.tsx`, columnas/filas/color en `GuidesCard.tsx`, `ObjectContextMenu.tsx` y guía de usuario |
| 13 | `33f3e7fb` | Lote 8 | Colores globales vivos (`globalColors.ts`), placeholders (`placeholders.ts`), máscaras de degradado (`gradientMask.ts`) y booleanas vivas opt-in (`liveBoolean.ts`) |
| 14 | `50992a76` | Auditoría | Corrección de hallazgos CRITICAL/HIGH/MEDIUM de auditoría ciega + 2 fixes visuales + suite adversarial `tests/adversarial-designer-lotes6-8.test.ts` |
| 15 | `136fd1de` | KISS | Unificación sobre `cloneLayer`, extracción de `renderHit.ts` (`render.ts` baja a 27.9 KB), `FadeMask` a `docType.ts`, `pageAvailable`/`mapPage`/`touchedClipIds`/`disposeDoc`/`isDesignerDoc` |
| 16 | `c12655b8` | Docs | Inventario completo de auditoría |
| 17 | *(este commit)* | Veredicto Opus | Arreglo de los 5 fallos del `npm test` de Opus (`InlineColor` en `GuidesCard`/`PalettePanel`, botón único `Export`, `paintBaseId` inmutable) y los 8 críticos del veredicto (`RetainedPage` fast-path solo en 1 page en (0,0); con varias pages, sin caché y «Clip view to pages» las dejaba vacías hasta la ronda 3 A, `FX_MAX_PX`+viewport clip en `renderInfinite`, `exportArea` con `activePageOf`/`pagesBounds`, `Backspace` guardado en `PagesStrip`, `liveBoolean` editable + mueve fuentes + guarda `isClip`, `fadeMask` en SVG/PDF, `doc.grid`+`layoutGrids` en `SnapSession`, `designer.doc.delete` + `trash_list`/`restore`), más `.hex` Lospec, `xmlUnescape` y culling en `drawPagePapers` |

### Spike paralelo de Pages (A vs B)
- Worktree `ogs-dm-lienzo/`: base `task/dm-lienzo-spike` (`6215bd09`), prototipo A `task/dm-lienzo-a` (`c1fa13eb`), prototipo B `task/dm-lienzo-b` (`881f2d6f`).
- Escena: 1 doc, 10 pages (1080×1080, gap 20 px), 200 shapes + 20 raster + objetos off-page (`tests/helpers/lienzoScene.ts`).
- Ganador **B (Viewport Composition)**: memoria pico zoom-in **1.30M px (~5.2 MB)** vs **16.01M px (~64 MB)** en A, nitidez real a 150% (`1.500` vs `1.141` degradada en A), culling 5/41 capas, export 1 page 0.366 ms vs 1.007 ms. Informe externo: `~/.local/share/ogs-workers/bus/20261213-lote6b-lienzo-spike.md`.

## 2. Mapa de archivos para auditoría externa

- **Pages (Lote 6b):**
  - Motor: `src/engine/design/docType.ts`, `pages.ts`, `pageOps.ts`, `pagesExport.ts`, `pagesSvg.ts`, `renderInfinite.ts`, `renderBlend.ts`, `renderHit.ts`, `render.ts`, `snap.ts`, `snapSession.ts`, `objectOps.ts`, `guides.ts`, `actions.ts`, `export.ts`, `svgImport/index.ts`, `designerPages.commands.ts`.
  - UI: `src/components/designer/stagePages.ts`, `stageCanvas.ts`, `Stage.tsx`, `StageRuler.tsx`, `fitView.ts`, `NavigatorModule.tsx`, `PagesStrip.tsx`, `PageEditOverlay.tsx`, `DocPageActions.tsx`, `PagesExportSection.tsx`, `ExportPanel.tsx`.
- **Papelera:** `src/engine/design/docActions.ts`, `commands.ts`, `guideTemplates.ts`, `src/components/designer/DocumentPicker.tsx`, `DesignerWorkspace.tsx`.
- **Lote 7:** `src/engine/design/shapeBoolean.ts`, `clipGeometry.ts`, `clipMask.ts`, `paletteRecolor.ts`, `layoutGrid.ts`, `src/components/designer/BooleanOps.tsx`, `drawGuides.ts`, `GuidesCard.tsx`, `PalettePanel.tsx`, `ObjectContextMenu.tsx`.
- **Lote 8:** `src/engine/design/globalColors.ts`, `placeholders.ts`, `gradientMask.ts`, `liveBoolean.ts`, `src/engine/shapeSpec.ts`, `src/engine/types.ts` (UI en `PalettePanel.tsx` y `ObjectContextMenu.tsx`).
- **Portapapeles:** `src/engine/design/objectClipboard.ts`, `objectMenu.commands.ts`.
- **Tests nuevos (11 suites):**
  - `tests/designer-pages.test.ts`, `tests/designer-pages-export-svg.test.ts`, `tests/designer-pages-ui.test.tsx`
  - `tests/designer-trash.test.ts`
  - `tests/designer-pathfinder-lote7.test.ts`, `tests/designer-palette-recolor.test.ts`, `tests/designer-layout-grids.test.ts`
  - `tests/designer-clipboard-leftovers.test.ts`
  - `tests/designer-lote8-global-colors.test.ts`, `tests/designer-lote8-features.test.ts`
  - `tests/adversarial-designer-lotes6-8.test.ts`

## 3. Evidencia y verificación (estado exacto)

- **`npm run check` (`scripts/check-all.mjs`):** **22/22 PASS** en `136fd1de` (`tsc`, `safeguards`, `protected`, `docs`, `sizes`, `dead-exports`, `engine-structure`, `commands`, `map` con 123 contratos, etc.). `render.ts` en 27.9 KB, `types.ts` en 29.3 KB.
- **Suites nuevas + adversariales (11 archivos):** **30/30 PASS** en `136fd1de`.
- **Suite completa de Vitest:** se corrió en `3274057c` (6,219 passed; los 4 archivos que fallaron se corrigieron en `c68b8825` y pasaron 100%). **Pendiente antes de fusionar a `main`:** re-correr `npm test` completo sobre el HEAD final.
- **Prueba visual en `dev:sandbox` (`http://127.0.0.1:5183`, detenido):** 0 errores de consola; verificados Pages, `PagesStrip`, `PageEditOverlay`, `Global colors`, `PagesExportSection` y `+ Columns (12)`. Los 2 defectos visuales encontrados (desborde de `Import` en 222 px y cierre de popover al activar `Edit pages`) se corrigieron en `50992a76`.
- **Auditoría ciega independiente + pasada KISS:** ejecutadas por subagentes externos solo-lectura sobre `4ff509cc..33f3e7fb` y `4ff509cc..50992a76`; hallazgos CRITICAL/HIGH/MEDIUM corregidos en `50992a76` y refactor KISS en `136fd1de`.

## 4. Ronda 3 A (rama `task/dm-r3a`): correcciones a lo de arriba

- **Lienzo:** con «Clip view to pages», las pages 2+ y la page 1 movida salían vacías. Con varias pages, cada frame recomponía todas las capas.
  - Ahora `stageNeedsInfinite` (en `stagePages.ts`) decide la vía sin mirar el flag y se memoiza por lista de capas.
  - La vía infinita sin FX usa teselas retenidas (`infiniteTiles.ts`).
  - Bench en `tests/infinite-stage-tiles.test.ts`, 10 pages: antes, 120 pintados por frame; con un frame sin cambios, 0; con 20 frames de paneo, 240 en lugar de 2400.
  - Documentos con FX en la vía infinita: siguen sin caché.
- **Persistencia:** `clipViewToPages` y `hidePages` se guardan; `editingPages` es efímero. Las pages se sanean al cargar.
- **Miniaturas y Navigator:** usan la page activa y el marco de todas las pages. Antes salían vacías con la page 1 movida.
- **Capas nuevas y selección de píxeles:** nacen en su page. Las máscaras llevan su origen (`PixelSelection.at`).
  - Pendiente: la exportación del área «selection» con máscara fuera de la page 1 (`exportJob.ts`, fuera de A).

## 5. Ronda 3 B: correcciones a lo que la fila 17 y la 3 daban por hecho

- **Booleana viva:** la fila 17 decía «mueve fuentes», pero solo `translateLayer` lo hacía. Flechas, arrastre, alinear, voltear y escalar devolvían las piezas a su sitio al liberar. Ahora todas pasan por `carryLive` (`affine.ts`). «Dividir objetos de debajo» respeta las guardas del lote 1.
- **`doc.grid`:** con `visible:false` anulaba el imán del usuario. Ahora el interruptor del usuario decide y `doc.grid` solo da el tamaño.
- **Interop SVG (fila 3):** las pages no aplicaban viewBox→page (mm, origen ≠ 0) y el artboard de Illustrator entraba también como objeto. El SVG multipágina no recortaba por page y la región de FX era `0,0,W×H`. Corregido, con tests de ida y vuelta.
- **Mover o duplicar page con objetos:** actuaba por capa entera; ahora actúa por objeto.
- **Colores globales:** un paso de deshacer por cada `onChange`; ahora uno por arrastre. «Bind» solo enlazaba el relleno; ahora también el trazo y el texto. Borrar pide confirmación inline.
- **Guías y pegar propiedades:** el candado no cubría «Guides from selection» ni el color; Clear y aplicar plantilla perdían el color. La parte «text» actuaba sobre la capa activa con formas elegidas.

## 6. Paridad del agente y mapa (ronda 3, rama `task/dm-r3c`)

- Hasta la ronda 2 faltaban comandos para exportar pages, invertir recorte, dividir los objetos de debajo, booleanas vivas, importar paletas y recolorear, columnas y filas, `doc.grid`, color de guía, guías desde un objeto, colores globales, marcadores de plantilla y degradado de desvanecimiento; `map-contracts.mjs` no registraba nada de pages. La ronda 3 añade 26 comandos (142 `designer.*`) y 4 contratos (`scripts/map-contracts-pages.mjs`, 127 en total). Prueba: `tests/designer-parity-r3c.test.ts` (12 casos por `run`). Ver [designer-menus](../features/designer-menus.md).
- Lo que la ficha seguía dando por hecho y no estaba: la paridad con el agente de los lotes 7 y 8. `layout_update` no tiene función de motor propia en la interfaz: el comando la hace por su cuenta.
- **Decisión del orquestador (criterio del usuario: lo más amigable, sin ruido y al estilo de los programas profesionales):** el SVG de varias pages guarda también los objetos que quedan fuera de las pages, como Inkscape; no se pierde contenido. La exportación de una sola page sí recorta a la page. «Guides from selection» con las guías bloqueadas avisa y no hace nada. `designer.page.move` mueve los objetos de la page por defecto, igual que el overlay.

## 7. Ronda 4 (rama `task/dm-r4`): cierre de la revisión de la ronda 3

- **Exportar «selección»:** la máscara se dibuja en su origen (`PixelSelection.at`), también en el SVG enmascarado. Antes una selección de la page 2 salía vacía o estirada sobre la page 1.
- **Teselas:** la clave usa un escalón de escala de 2^(1/4) y píxeles enteros; la tesela se dibuja escalada a la vista exacta. Un paneo subpíxel reutiliza las teselas y un zoom lento compone pocas. Con un modo de fusión no normal el frame se dibuja directo sobre el papel, igual que la exportación.
- **Booleana viva:** `patchShape` (campos W/H/X/Y, asas, nudos) lleva las fuentes con `carryLive`.
- **Colores globales:** un paso de deshacer por gesto de puntero, sin temporizador. `global_color.bind` usa el helper de la interfaz (salta capas bloqueadas u ocultas) y cuenta solo lo que cambió.
- **Saneado al cargar:** repara en vez de descartar (tamaños acotados, ids duplicados renombrados, page 1 duplicada como page normal, posiciones NaN recolocadas) y lo dice en un aviso. Las entradas nulas o basura de `docs` se saltan sin tocar. Se registra explícitamente en `storeWiring.ts`.
- **SVG:** un rect «Artboard» solo es page en archivos de Illustrator y si es un marco liso; los de Figma o Sketch siguen siendo objetos.
- **Comandos de formas:** rechazan capas ocultas, como la interfaz (`uneditablePicks` en `commandPicks.ts`).
- **Menores:** color de guía sin paso vacío con las guías bloqueadas (`applyGuideColor`); sin `<clipPath id="page">` muerto; miniatura de la Library = page 1; un grupo de recorte se mueve entero o no se mueve; duplicar page copia las formas bloqueadas; `updateLayoutGrid` en `layoutGrid.ts`.

## 8. Estado al cierre (2026-12-14) y pendiente para la próxima sesión
- **Rama:** `task/designer-menus` @ d016d214 (rondas 3 y 4 incluidas), sin fusionar en main. La suite completa pasa entera: 889 archivos y 6329 tests. `check-all` 22/22.
- **Capturas antes/después** (sandbox, main 62031500 frente a la rama): `../capturas-designer-menus-20261214/` (`antes/`, `despues/`, `lado-a-lado/`), fuera del repo.
- **Fallos de interfaz** que muestran las capturas y no cubren los tests (pendientes):
  1. El «…» sobre la page mezcla acciones de page y de documento: su «Delete» manda a la Papelera el documento entero. La tira de pages no se ve; queda dentro de «Pages (2)».
     - Debe haber un menú de page (borrar page con undo, renombrar, duplicar, mover) separado del de documento.
     - La tira debe estar visible sin ruido.
  2. El texto nuevo nace blanco, 96 px y negrita: es invisible sobre fondo blanco. En main nace oscuro. Hay que recuperar un color por defecto legible.
  3. Exportar con una page vacía activa enseña una vista previa en blanco con el aviso «white on a white page». Una page vacía debe decir que está vacía, o la exportación debe tomar la page con contenido.
  4. El menú del objeto tiene unas 16 entradas y es demasiado alto. Hay que agruparlas en submenús siguiendo la regla «sin ruido visual».
- **Menores:**
  - Sombra blanca difusa en el borde derecho de la page 1.
  - El selector de fondo de «Start a design» crea un lienzo transparente aunque marque blanco (ya pasa en main).
  - La rueda del ratón sobre el popover de color lo cierra (también en main).
- **Otros pendientes:**
  - Marcadores de plantilla visibles y rellenables (lote 8: falta la decisión del usuario).
  - «More…» como selector de la Library.
  - FX en la vía infinita sin caché de teselas.
- **Criterio del usuario ante cualquier ambigüedad:** lo más amigable, sin ruido visual y versátil para un profesional de Figma, Illustrator o Inkscape.

## 9. Ronda 5 (rama `task/dm-ui4`): 4 fallos de interfaz, pulido en vivo y auditorías (Sonnet + 2 Neon)
- **Menú de page separado + menú de documento completo:** `DocPageActions.tsx` es un menú compacto exclusivo de page (`Rename`, `Size, preset & template…` con medidas propias/presets/Library templates vía `applyTemplateToPage`, `Duplicate`, `Duplicate with objects`, `Move / resize pages`, `Fit page to content` acotado a la page activa, fondo, `Copy page as PNG` sobre la page activa vía `exportSinglePage` y `Delete page` con 1 paso de undo). `DocumentMenu.tsx` recupera las acciones a nivel documento (`Rename document…`, `Duplicate document`, `Delete document` → Papelera) y muestra las dimensiones de la page activa.
- **Tira de pages, navegación y Arrange:** `Stage.tsx` activa cualquier page al hacer clic en el lienzo (releyendo `current` al instante), muestra `<PagesStrip>` en una sola fila con scroll horizontal nativo (`wheel` no pasivo respetando `ctrl+wheel` zoom y `touch-action: pan-x`, desplazada cuando hay reglas), y `PagesStrip.tsx` + `pageOps.ts` incluyen **Arrange** (`Side by side`, `Magazine spreads`, `Grid`, `Vertical stack`) con check `Move content with pages`, pertenencia por mayor intersección, preservación de grupos de recorte (`isClip`/`clipBy`), una sola pasada atómica y sin pasos vacíos de undo.
- **Color legible para texto nuevo y fondo de workspace:** `DEFAULT_TEXT_STYLE` en `storeBindings.ts` vuelve a `#141418` (`48 px`, peso `600`); `readableTextColor` en `exportContrast.ts` ajusta contraste en `tools/text.tsx` y `addEmptyLayer(..., 'text')` sobre papel blanco, gris oscuro y damero transparente (`background: null` → `#f4f4f6`). `CanvasSize.tsx` + `persistUi.ts` añaden fondo configurable de workspace (`stageBg`, persistido y saneado) con etiquetas/bordes de page que invierten contraste automáticamente sobre fondos claros.
- **Exportar con page vacía activa:** `hasVisibleContentInBox` (incluyendo trazos Lineart, respetando `clipInverted` e ignorando `isClip`/opacidad `0`/texto vacío) + `emptyPageNotice` en `exportContrast.ts` y `ExportPanel.tsx` (usando `activePageOf(doc).background` y refrescando al cambiar `activePageId`/`pages`/`page1`).
- **Dock, Quick settings, Tools y Shape Builder:** sin fondo cuadrado `::before` en `prompt-box.css`; Quick settings visibles en todos los anchos con scroll horizontal en `<= 767px`; `Shape Builder` y `Knife` movidos a `TOOLS_GRID_FAMILIES`; `builderSet` con fallback cross-layer acotado a `Shape Builder` (sin fugarse a `knifeCut`); `ensurePaintLayer(at)` pinta en cualquier page sin duplicar capas fuera de page y sincronizado con `paintCandidate`; `resizeCanvas` multipage redimensiona solo la page activa; `stageCanvas.ts` elimina los dos cuadros fantasma en `(0, 0)`.
- **Menú del objeto agrupado:** `ObjectContextMenu.tsx` agrupa en `<= 9` entradas de primer nivel, conserva `Fade mask` con `layers.length === 1`, deshabilita `Clipping` cuando no aplica y `ContextMenuShell.tsx` conserva el flip hacia la izquierda en viewports estrechos.
- **Pruebas y auditorías:** `tests/designer-ui4-fixes.test.tsx` (7 casos reales: 4 fixes + `Size/Preset`/`Fit` + `arrangePages` con desborde/clips/`moveObjects: false`/undo/no-op + `applyTemplateToPage` ×2 sin colisiones de IDs + paridad de comandos `designer.page.arrange` y `designer.page.apply_template` en `designerPages.commands.ts` + `ensurePaintLayer` + `builderSet` + `stageBg` persistido) y `tests/node-side-panel.test.ts` (`dd0e3a50`). Pulido visual móvil/desktop en `3f61db4d` (ocultar `.brand-mark` tras el botón de colapsar en móvil, ocultar scrollbar nativa de `.stage-pages-bar`, `rowGap` 64–72 px en `Grid`/`Spreads`/`Column`). Auditorías externas: Sonnet 5.5 High + 2× Neon KISS + auditoría completa de sesión Neon; verificado visualmente en `dev:sandbox` (`1440×900` y `375×812`).

## 10. Ronda UI5 (`task/dm-ui5`, 11 commits sobre `d816bae1` → `c181c202`, 2026-12-14)

- **Bloque 0 (`bb1fd8fc`, `0dc03c59`):** actualizada la huella `BEFORE_HASHES.commands` en `tests/media-schema-parity.test.ts`, documentados `designer.page.arrange` y `designer.page.apply_template` en `docs/features/designer-menus.md`, anclado `page-arrange-and-template-commands` en `scripts/map-contracts-pages.mjs` (128 contratos en `docs/map.md`) y ajustada la fixture hex `#112233` en `tests/commands-smoke.test.ts`, el copy `"draw or pick..."` en `ShapeBuilder.tsx` y `gap: undefined` en `tests/designer-ui4-fixes.test.tsx`.
- **Bloque 1 — Seguridad de datos (`a1ae7773`, `dcf09fad`, `c181c202`):**
  - `arrangePages` y `movePage` (`src/engine/design/pageOps.ts`) ahora mueven capas y formas bloqueadas (y grupos de recorte) junto con su page dueña cuando `moveObjects` está activo (mover una page es layout, no editar el objeto).
  - `applyTemplateToPage` (`src/engine/libraryTemplate.ts`) reemplaza los objetos de la page destino (`removePageObjects`) en vez de apilar duplicados; si la plantilla tiene varias pages, añade las pages 2..N a la derecha de las existentes sin solapar vecinas, todo en 1 paso de deshacer. En `DocPageActions.tsx`, si la page tiene contenido (`countPageObjects > 0`) pide confirmación (`MenuConfirm`) con el conteo de objetos; si la plantilla tiene >1 page (`inspectTemplatePages`), avisa incluso en page vacía y ofrece **Cancel**, **Page 1 only** (`addExtraPages: false`) y **Add as new pages** (`addExtraPages: true`).
  - `DocumentMenu.tsx` separa visualmente `Delete document` de `Duplicate document` con `<hr className="pc-menu-sep" />` y pide confirmación contextual (`Move “<nombre>” to Trash?`) antes de enviar a la papelera.
  - Tests: `tests/ui5-block1-engine.test.ts` (4 casos) y `tests/ui5-block1-ui.test.tsx` (2 casos).
- **Bloque 2 — Entradas perdidas y comando de fondo (`443650d8`):**
  - Restauradas en `DocumentMenu.tsx`: `New document like this` (`newArtboardLike`), `Properties` (`requestInspectorFocus('transform', { mode: 'focus' })`) y `Copy document` (`copyDocImage`).
  - Añadido comando del agente `designer.workspace.set_background` en `src/engine/design/designerPages.commands.ts` (valida hex `#RGB`/`#RRGGBB` o `null`), actualizado recuento en `tests/designer-commands.test.ts` (`145` comandos `designer.*`, `253` totales) y huella en `tests/media-schema-parity.test.ts`.
  - Test: `tests/ui5-block2.test.tsx` (2 casos).
- **Bloque 3 — Comportamiento (`87478e66`, `adfd24be`, `c181c202`):**
  - Texto nuevo (`src/components/designer/tools/text.tsx`, `QuickSettings.tsx`, `EmbeddedDesignerBar.tsx`, `actions.ts`, `store.ts`): `readableTextColor` solo se aplica al color por defecto sin tocar; si el usuario elige explícitamente un color (`ui.textColorCustom = true`), se respeta incluso blanco sobre blanco.
  - Borrador en Page 2 y unificación (`src/engine/design/actions.ts`, `StagePaintCommit.ts`, `tools/paint.tsx`): `resolvePaintTarget(doc, erase, at)` es la fuente única de verdad compartida por `paintCandidate` y `ensurePaintLayer`; en modo borrador sobre Page 2 busca una capa raster borrable en Page 2 (y la activa) o avisa con toast `"No raster layer to erase on Page 2."` (también si Page 1 tiene activa una capa vectorial o bloqueada).
  - Shape Builder (`src/engine/design/shapeBuilderSet.ts`, `ShapeBuilder.tsx`, `shape-builder.css`): sin selección previa actúa sobre las formas editables de la page activa, resalta la región en hover antes del clic con rayado/borde azul de alto contraste (`adfd24be`) y apila el HUD (`.shape-builder-hud`) sin solapar la tira de pages.
  - Test: `tests/ui5-block3.test.tsx` (4 casos).
- **Bloque 4 — Pulido (`cd0aa4a9`, `dcf09fad`):**
  - `PagesStrip.tsx`: la rueda solo captura y detiene la propagación cuando la tira desborda horizontalmente (`scrollWidth > clientWidth`); pasa `gap: undefined` al menú Arrange para respetar los espaciados propios de cada layout (`row: 24`, `grid: 32/64`, `spreads: 72`, `column: 64`).
  - `pageOps.ts` / `designerPages.commands.ts`: `arrangePages` respeta el `gap` explícito en todos los layouts y mantiene los defaults espaciosos solo cuando se omite.
  - `stagePages.ts`: `drawPageShadow` usa `shadowBlur` en píxeles de dispositivo (`10 * dpr`, sin dividir por `zoom`) y base oscura `#26262b` en pages transparentes, eliminando el halo blanco difuso en el borde derecho de Page 1.
  - Test: `tests/ui5-block4.test.tsx` (3 casos).
- **Fix panel izquierdo en tablet (`59fc2e76`, `dcf09fad`):** `sidebar-nav.css` fija `width: 13rem` en `.sidebar.is-wide`, `13.375rem` en `:root .sidebar.is-peek.is-wide` y `position: static; margin: 0 0 0 auto;` en `.sidebar.is-wide .side-collapse` (no pisa «Open Gen Studio»); `tablet-layout.css` sube `.sidebar.is-tablet-overlay` a `z-index: 80` (por encima de `.sidebar-backdrop` en `75`) con fondo sólido `var(--surface)` en `::before`.
- **Auditoría adversarial Hydrogen (`13fd98dc` + caso multipágina en `dcf09fad`):** 21 casos iniciales (18 aguantaron + 3 bugs reales rotos y corregidos con RED→GREEN) + 1 caso añadido en `dcf09fad` = **22 tests** (`13` en `tests/adversarial-ui5-hydrogen.test.ts` + `9` en `tests/adversarial-ui5-hydrogen-ui.test.tsx`):
  1. `resolvePaintTarget` (modo borrador) exige `!isProtectedImage(l)` para no borrar imágenes protegidas en Page 1 ni en Page 2.
  2. `drawingChoiceFirst` recibe las coordenadas de documento (`docAt`) y evalúa `paintCandidate(doc, erase, docAt ?? at)` sobre la page pulsada en vez de la capa activa de Page 1.
  3. `addEmptyLayer(..., 'text')` respeta `ui.textColorCustom` igual que la herramienta Texto.
- **Evidencia visual antes/después en `dev:sandbox` (`127.0.0.1:5183`):** 8 pares completos (`01` a `08`, par 03 `03-template-no-confirm.png` vs `03-template-confirm.png`) fuera del repo en `../capturas-designer-menus-20261214/ui5-before/` (sobre `d816bae1`) y `../capturas-designer-menus-20261214/ui5-after/` (sobre `task/dm-ui5`).
- **Cierre KISS × SOLID pre-fusión (2026-12-14):**
  - `partitionLayersByPage` en `src/engine/design/pageOps.ts` como fuente única de verdad de pertenencia por mayor intersección compartida por `countPageObjects`, `removePageObjects`, `arrangePages` y `libraryTemplate.ts` (se mantienen `insidePart` en `movePage`/`duplicatePage` por contrato R3b/R4; se privatizan `safeLayerBox`, `ownerPageOfBox`, `vectorShapeOwnerMap`).
  - `applyTemplateToPage(..., { addExtraPages: false })` filtra las capas de página 1 *antes* de `copyDocPixels`, evitando copiar blobs raster huérfanos de páginas 2..N en IndexedDB.
  - `resolvePaintTarget` en `src/engine/design/actions.ts` unifica el predicado `editableRaster`; `src/components/designer/tools/paint.tsx` comprueba si la capa raster activa cubre el punto pulsado antes de mostrar `blocked` (borrar en Page 2 vacía con una raster bloqueada activa en Page 1 muestra `"No raster layer to erase on Page 2."`).
  - Paridad ADR 0030: `designer.page.apply_template` expone `replace?` y `addExtraPages?` (`BEFORE_HASHES.commands` actualizado en `tests/media-schema-parity.test.ts` y `docs/features/designer-menus.md`); `DocPageActions.tsx` protege `requestTemplate` con `busy`; `persistUi.ts` persiste y sanea `textColorCustom`; `tokens.css` añade `--canvas-pick` / `--canvas-pick-fill` consumidos por `shape-builder.css`.
  - Capturas antes/después en `../capturas-designer-menus-20261214/ui5-polish-before/` y `ui5-polish-after/` (`dev:sandbox` `127.0.0.1:5183`); 5 tests nuevos en `tests/ui5-kiss-solid-fixes.test.ts`.
- **Verificación final y fusión:** `node scripts/check-all.mjs` **22/22 PASS**; suite UI4/UI5/KISS/Pages/Parity **12/12 archivos (60/60 tests) PASS**; fusionado en `task/designer-menus` y `main` (sin `push`).
