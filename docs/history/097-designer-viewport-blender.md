# 097 — Designer: modos de viewport estilo Blender, reorganización móvil/desktop, Elements 2×2, Color Picker 3 tabs y auditorías (2026-12-18/19)

Cierre completo de `task/viewport-modes`: ergonomía de viewport estilo Blender, simplificación móvil/desktop de la barra superior y paneles (`Create`, `Chat`, `Color Picker`), toolbox personalizable, `Tools` categorizado, `Elements` compacto con colecciones 2×2 + drag-and-drop, y consolidación KISS de tokens y cápsulas.

## 1. Viewport Display Modes, Snap y Stabilizer contextuales
- **`src/lib/viewportDisplay.ts`**: store efímero (`{ wireframe: false, fxEnabled: true, overlays: true }`) que nunca muta `DesignDoc`, no empuja al historial ni altera exportaciones.
- **`src/engine/design/render.ts`**, **`renderWireframe.ts`**, **`renderInfinite.ts`**: `{ skipFx?: boolean; wireframe?: boolean }` saltando cachés retenidos/tiled para no contaminar el render normal ni exports.
- **`src/components/designer/stageCanvas.ts`** y **`Stage.tsx`**: `overlays: false` acotado a guías, grillas, reglas y snap (conservando previews de forma/gradiente, handles de transformación, nodos de curva, `CropOverlay`, `PageEditOverlay` y chrome de página).
- **`src/components/designer/ViewportDisplayBar.tsx` + `.css`** y **`StabilizerControl.tsx`**:
  - Desktop: cápsula unificada `( Wireframe | FX | Overlays | Ruler )`, botón de imán contextual y `Stabilizer` solo en herramientas de trazo (`brush`, `pencil`, `lineart`, `eraser`, etc.).
  - Móvil: topbar única (`← 📄 | Designs` a la izq; `↶ ↷ | 🧲/~ contextual | 👁 % | ☰` a la derecha) con controles de zoom (`−/%/+`, `Fit`, `100%`, `Width`) integrados en el popover de `Viewport` y sin 2.ª fila flotante ni punto de guardado suelto.
- **Cámara vertical y panel `N`**: `ZoomPill variant="corner"` vertical en desktop y atajo `N` (`toggleFloatingTransform`) respetando `panelSide: 'left'` y `x >= 24`.

## 2. Toolbox personalizable, Tools categorizado y Elements 2×2
- **`src/lib/toolboxPrefs.ts`** y **`ToolboxCustomize.tsx`**: botón `⋮` en toolbox para elegir `Layout` (`Bar` / `Left` / `Right`), `Size` (`S/M/L`, acotado a desktop), `Collapse button`, `Pin tools` (grilla 2 cols) y `Edit order` (arrastre con captura en el contenedor `listRef` + teclado con flechas).
- **Unificación horizontal/vertical**: `ToolDock` unificado en ambos layouts, botón `Panels` siempre visible en móvil y `Create`/`Chat` integrados en la toolbox móvil entre `Text` y `⋮`.
- **`src/components/designer/ToolsGridPopover.tsx`**: popover `Tools` categorizado (`Draw · Vector · Select · Rulers · View`) con cápsula abajo en horizontal y arriba en vertical; elegir una herramienta cierra sin abrir `Settings`.
- **`src/components/designer/ElementsCard.tsx`** y **`src/engine/design/elementDiagrams.ts`**:
  - `Shapes` compacto de 4 columnas (1-tap activa herramienta nativa de forma y cierra; drag-and-drop con fantasma flotante inserta en el lienzo y pasa a `Edit`).
  - `Collections` como tarjetas 2×2 con drill-in (`Flowchart`, `Block diagrams`, `Arrows`, `Decorative` y colecciones del doc/Library) y botón `+` independiente para crear/importar.

## 3. Create, Chat, Color Picker y consolidación KISS
- **`DesignerSideFrame.tsx` / `Composer.tsx`**: `Create` compacto (selector de tipo/motor en cabecera, checkbox `New layer`, botón `+` con `Attach`/`Library`), `Chat` de ancho completo abajo en móvil con tirador de altura, y cierre por `Escape` acotado a `cornerOpen`.
- **Color Picker 3 pestañas (`Sliders | Picker | Palettes`)**: plano 2D + barra arcoíris de tono, `Primary/Second`, `Copy`, `Save` y `Recent`.
- **Tokens KISS (`tokens.css`, `ui.css`, `designer-mobile-dock.css`)**: cápsulas `--pill-tabs-*` (con soporte `claro`/`blanco`), tirador único `.sheet-grip-pill`, sombras por token (`--bar-shadow`/`--shadow-pop`), alineación pixel-exacta de barra rápida/popovers con el dock móvil y limpieza de CSS huérfano.

## 4. Auditorías y verificación final
- **Auditorías independientes**: `neon-kiss` (KISS/SSOT), `helium-adversarial` (QA Playwright móvil/desktop con capturas verificadas) y auditoría final cruzada **Sonnet 5.5 + Helium** (3 hallazgos confirmados y reparados: fuga global de `Escape` por `open` sin declarar, alcance excesivo de `overlays: false`, y pérdida de `pointerCapture` al reordenar hacia abajo en Chromium).
- **Suite completa**: `node scripts/check-all.mjs` **22/22 PASS**; `vitest run` **908/908** suites activas PASS (`6,460` tests PASS, `+5 expected fail`, `+5 skipped`, `0` fallos).
