# 097 — Designer: modos de viewport estilo Blender, Snap, cápsula de cámara vertical y panel `N` (2026-12-18)

Resumen de los cuatro frentes implementados en `task/viewport-modes` (inspirados en la ergonomía de viewport de Blender), manteniendo el estado de vista efímero y no destructivo.

## 1. Prioridad 1 — Viewport Display Modes (`Wireframe`, `FX`, `Overlays`)
- **`src/lib/viewportDisplay.ts`**: store mínimo con `useSyncExternalStore` (`{ wireframe: false, fxEnabled: true, overlays: true }`). Nunca muta `DesignDoc`, nunca empuja pasos al historial ni altera exportaciones PNG/JPG/SVG/PDF/ZIP.
- **`src/engine/design/render.ts`**, **`renderWireframe.ts`**, **`renderInfinite.ts`**: opciones opcionales `{ skipFx?: boolean; wireframe?: boolean }` en `drawDoc` / `drawLayer` / `drawDocInfinite` (por defecto `false`, saltando cachés retenidos/tiled cuando están activas para no envenenar el render normal ni exports). Wireframe dibuja contornos `1px` escalados por zoom en `#60a5fa` y cajas con cruz diagonal para ráster/texto.
- **`src/components/designer/stageCanvas.ts`** y **`Stage.tsx`**: `overlays: false` omite guías, grillas, reglas, selección, handles y overlays DOM; `fxEnabled: false` omite capas FX y blur por forma sin alterar capas desarrolladas.

## 2. Prioridad 2 — Precisión (`Snap`) y cápsula de vista unificada
- **`src/components/designer/ViewportDisplayBar.tsx` + `.css`**: en escritorio (`>= 768px`), cápsula de vidrio unificada `( Wireframe | FX | Overlays | Ruler )` junto al botón de imán `SnapControl variant="topbar"` (con brillo en reposo al `78%` de `--text`).
- **Móvil (`<= 767px`)**: grupo compacto `[Magnet] [34% v] [Eye]` en `.designer-mobile-history-pill` (`DesignerWorkspace.tsx`, `designer-mobile-dock.css`), con fila `Snap` dentro del popover `Viewport display`.

## 3. Prioridad 3 — Cápsula vertical de cámara (`ZoomPill variant="corner"`)
- **`src/components/designer/ZoomPill.tsx`** y **`src/styles/right-panel-modular.css`**: en escritorio cuando `zoomPlace === 'corner'`, cápsula vertical flotante abajo a la derecha (`+`, `%`, `-`, `Fit`, `Hand` para pan, y `Reset camera` cuando hay rotación/volteo). `variant="topbar"` permanece horizontal y `is-corner` se oculta en `<= 767px`.

## 4. Prioridad 4 — Panel `N` flotante (`Transform & Page`)
- **`src/components/designer/panelModules.ts`**, **`LayersPanel.tsx`**, **`designerKeys.ts`**, **`src/engine/shortcuts.ts`**, **`PanelExtraModules.tsx`**: atajo `N` (fuera de `<input>`/`<textarea>`/`contenteditable` y sin `e.repeat`) dispara `ogs:designer-toggle-n-panel` -> `toggleFloatingTransform(...)`, abriendo/cerrando `Transform & Page` flotante en la esquina superior derecha (respetando `panelSide: 'left'` y `x >= 24`, sin efecto en móvil).

## 5. Auditoría ciega (Helium QA + Neon KISS) y correcciones
- Separación estricta de `beforeAfter` vs `fxEnabled: false` en `stageCanvas.ts` (evita sustituir capas desarrolladas al desactivar FX y conserva `fadeMask`/viewport culling).
- Soporte de `panelSide === 'left'` en `toggleFloatingTransform`; fondo neutro en `.viewport-snap-btn.is-open` cuando Snap está apagado; `ctx.transform(...)` en `renderWireframe.ts`; selector reactivo de `paintMode` en `ViewportDisplayMobileButton`.
- Verificación: `node scripts/check-all.mjs` **22/22 PASS**, `tests/viewport-display.test.ts` + `tests/blender-viewport-controls.test.ts` + suites afectadas y Playwright desktop/móvil (`0` errores de consola/página, `0` desbordamiento horizontal).
