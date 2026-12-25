# 108 — Studio Board (Designer pizarra vectorial + Nodes esencial), Export Simple multipágina y móvil

**Fecha:** 2026-12-25  
**Rama:** `task/studio-designer-board` → `main`

## Resumen
Modernización integral del **board derecho de Studio** (Designer embebido enfocado a pizarra vectorial + Nodes embebido con acciones esenciales) junto con correcciones de raíz compartidas con el Full Designer y mejoras de usabilidad en móvil y exportación simple.

## Cambios principales

### 1. Designer embebido (pizarra vectorial) y correcciones de raíz en Full Designer
- **Lienzo infinito estilo Inkscape (`stageCanvas.ts`):** pasteboard sin recorte en el board embebido, también en precisión lineal 16-bit / 32-bit float con WebGL2 (pinta el pasteboard fuera de página antes de superponer `precision.frame.canvas`).
- **Auto-select forzado y bugs de raíz (`move.tsx`, `stageState.ts`, `objectGroupTree.ts`):**
  - En el board embebido `Select` opera siempre en `autoSelect` y modo objetos (`editLayers = false`), sin alterar Full Designer.
  - **Fix de raíz en `clickPick` (`objectGroupTree.ts`):** los trazos `Lineart` (`layer.strokes`) ahora se seleccionan en el primer clic simple tanto en Full Designer como en el embebido.
  - **Auto-select sobre capas bloqueadas (`move.tsx`):** si la capa superior bajo el puntero está bloqueada, cae a `topObjectLayer` para alcanzar objetos desbloqueados debajo.
- **Borrador vectorial de pizarra (`vectorBoardErase.ts`, `paint.tsx`, `types.ts`, `Stage.tsx`, `BrushCursor.tsx`):**
  - En el board embebido, `eraser` reutiliza `eraseStroke`, `erasePath` y `eraseArea` para borrar trazos Lineart, contornos y formas rellenas en todas las capas vectoriales visibles y desbloqueadas en **1 solo paso de Undo**, respetando `pickable(layer, s)` (formas y grupos ocultos/bloqueados) y con cursor circular vía `ToolDescriptor.roundCursor`.
- **Barras compactas (`EmbeddedFileMenu.tsx`, `EmbeddedDesignerBar.tsx`, `EmbeddedLayers.tsx`, `DesignerWorkspace.tsx`):**
  - Barra superior: menú `File` completo (`New…`, `Open…`, `Import`, `Save to Library…`, `Export…`), `+` (New), nombre truncado del documento (`.studio-designer-name`), `Pan`, `Undo/Redo`, `ZoomPill`, `Pages`, `Download` (propagado a Full Designer) y `⋯`.
  - Barra inferior: `Select | Elements | Lineart | Eraser | Text` + `Size/Stroke`, `Opacity` por objeto (`Droplet`), `Color` (`InlineColor` con `useHistoryDrag`) y `Layers` (+ nueva capa, duplicar, bloquear/desbloquear).
  - Ediciones atómicas de Undo en sliders, selecciones heterogéneas de formas (`patchPickedShapes` con callback por forma) y trazos Lineart multicapa (`patchPickedStrokes`).

### 2. Nodes embebido y confirmación contextual de borrado
- **Hook compartido `useGraphHistory` (`useGraphHistory.ts`, `CanvasNavigation.tsx`, `EmbeddedControls.tsx`):** unifica historial Undo/Redo con `Ctrl+Z/Y` acotado al foco del board (`insideRef`) y bloqueo durante ejecuciones `running`/`queued`.
- **Barra esencial embebida (`EmbeddedControls.tsx`, `NodeWorkspace.tsx`):** `+ Add node`, `Undo/Redo`, `Delete`, `Zoom/Fit`, `Operations` y `NodeEmptyState`, renombrando el enlace a `Full Nodes` y elevando `.node-problems` para no solapar `Fit view`.
- **Confirmación contextual al pulsar iconos Trash (`LinkBar.tsx`, `NodeWorkspace.tsx`, `Operations.tsx`):** `useDeleteRequest` admite `{ confirm: true }` para mostrar `alertdialog` contextual (`Cancel` / `Delete`, incluyendo grupos vacíos/especiales) al pulsar iconos de papelera en Embedded Nodes, Full Nodes y Operations, manteniendo el borrado por teclado (`Delete`/`Backspace`) inmediato.

### 3. Export Simple multipágina y móvil
- **Selector de página en modo Simple (`ExportPanel.tsx`, `ExportSimpleTab.tsx`, `ExportPanel.css`):** en documentos multipágina aparece `Page` (`1 · Page 1`, `2 · Page 2`, …, `All pages (N)`), sincronizado con el preview en vivo y con `prepareDesignExport` para respetar `filename`, color de fondo, `fitInstagram` y `quality` en todos los formatos.
- **Studio Board en móvil (`StudioBoard.tsx`, `studio.css`, `responsive-touch.css`):** oculta `TopBar` cuando el board móvil está abierto, reduce la barra superior a `2.5rem` alineada junto al botón `≡` (`padding-left: 3.125rem`) y muestra tabs compactos solo con iconos de `14px` (`Image`, `Network`, `DesignerIcon`).
- **Avisos descartables en Chat (`FeedList.tsx`):** botón `×` en avisos persistentes sin eludir límites de presupuesto.

### 4. Sincronización de tests de Hito 107
- Actualizados los 3 archivos desfasados en `main` tras Hito 107 (`designer-commands.test.ts`, `media-schema-parity.test.ts`, `settings-layout.test.ts`) para dejar la suite completa 100 % verde.

## Verificación
- **Auditorías:** Neon externo (KISS/DRY/arquitectura) + auditoría independiente + QA visual/adversarial Helium (Desktop `1280×800` y Móvil `390×844`, 0 errores JS).
- **`npm run map && npm run check`:** **22/22 PASS**.
- **Vitest:** 9 suites críticas **110/110 PASS**, 3 suites sincronizadas de Hito 107 **26/26 PASS**, y batería completa sin regresiones (**6.797+ PASS**).
