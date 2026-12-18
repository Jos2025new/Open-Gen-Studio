# 095 · Auditoría UI pantalla a pantalla, arquitectura 3 zonas y panel Frames & Layouts (2026-12-18)

Evidencia de la sesión del 2026-12-18 (no estado actual). Base: `main` `33799046`. Rama de trabajo: `task/ui-audit` (`1752cf61` + cierre `Frames & Layouts`).

## 1. Auditoría UI pantalla a pantalla (`1752cf61`)

- **Canvas móvil (`<= 767px`):** controles flotantes sin solapamientos y dock adaptado a pantalla estrecha.
- **Omnicanvas (`useOmniFraming.ts`):** encuadre inicial y márgenes respetando topbar/dock sin recortes.
- **Studio Hub / Home (`HomeView.tsx`, `SessionRow.tsx`, `studio-hub-desktop.css`):** tarjetas limpias y sin cabeceras duplicadas en `Library` / `Home` (`TopBar.tsx`, `GalleryPanel.tsx`, `browser-chrome.css`).
- **Composer (`Composer.tsx`, `prompt-box.css`, `CaptureChip.tsx`):** menú `+` estable, placeholder de 1 línea y etiqueta `"Capture"` en `Create`.
- **Studio Board (`SpaceBoard.tsx`, `space.css`):** defaults y deduplicación de herramientas respecto al dock de Designer.
- **Settings y Command Palette (`SettingsPanel.tsx`, `ProvidersTab.tsx`, `Settings.css`, `CommandPalette.tsx`, `CommandPalette.css`):** alineación responsive móvil/desktop, foco visible y scroll sin overflow horizontal.

## 2. Arquitectura unificada de 3 zonas en Designer

- **Dock flotante inferior (herramientas activas únicamente):** retirados `Frames` (`layout`), `Designs`, `Create`, `Conversation` (`Chat`), y agrupados `Pan` (`Hand`) + `Zoom` dentro del menú grid `Tools` (`ToolDock.tsx`, manteniendo atajos `H` / `Space`). Rediseño glass-pill en móvil (`<= 767px`, `designer-mobile-dock.css`) bajando a **2 barras flotantes** (`Edit Object|Layer · Auto-select` + `[dock] [Panels]`) con `.mbs-quickbar` oculta cuando `MobileBottomSheet` está cerrado.
- **Esquina superior izquierda (`DesignerWorkspace.tsx`):** `Designs`, `Create` y `Conversation` (con `.canvas-nav-badge` / `.pulse-dot`), en sub-fila alineada con `←` / `≡•` en móvil (`[Designs] [Create] [Chat] | [Undo] [Redo] ... [34% v]`) y en píldora glass prominente en desktop (`>= 768px`, `.designer-desktop-corner-bar`).
- **Paneles laterales y superficies continuas (`PanelModuleCard.tsx`, `MobileBottomSheet.tsx`):** cabeceras `.dock-module-head`, `.floating-module-head` y `.mbs-header` sin franjas de color ni bordes duros; chevron de colapso movido a la derecha del título (`[icono] Título [chevron]`).

## 3. Panel modular `Frames` (`Sizes`, `Layouts`, `Grids`, `Guides`, `Library`)

- **Módulo nativo desacoplable (`panelModules.ts`, `PanelRail.tsx`, `LayersPanel.tsx`, `MobileBottomSheet.tsx`):** `frames` registrado en `PANEL_MODULES` (`defaultFloating: { w: 300, h: 420 }`) y en `MOBILE_SHEET_MODULES` (`repeat(7, minmax(0, 1fr))` en `.mbs-quickbar`).
- **Motor (`libraryTypes.ts`, `gridTemplates.ts`, `layoutTemplates.ts`):**
  - `template?: boolean | 'guides' | 'grid' | 'layout'` (con `templatesOf()` estricto `=== true`).
  - `gridTemplates.ts`: `gridSetsOf`, `saveGridSet`, `applyGridSet`, `removeGridSet`.
  - `layoutTemplates.ts`: `LAYOUT_PRESETS` (15 collages Canva), `applyLayoutSlots`, `clearLayoutSlots`, `layoutSetsOf`, `saveLayoutSet`, `applyLayoutSet` (escalado al lienzo destino), `removeLayoutSet`, `gridToLayoutSlots`, `guidesToLayoutSlots`, `sliceGridToLayout`, `sliceGuidesToLayout`.
- **UI (`FramesCard.tsx`, `FramesCard.css`, `DocumentMenu.tsx`):**
  - 5 pestañas en track píldora (`Sizes | Layouts | Grids | Guides | Library`), tarjetas de superficie única con miniaturas SVG proporcionales (`vector-effect: non-scaling-stroke`), slider `Spacing` (`0–40px`) + `Clear`, acciones contextuales `Convert to layout` / `Slice to layout` / `Save as layout…` en `Grids`/`Guides` y en `DocumentMenu`.
  - Formulario `Save as template…` (`Document` | `Layout` | `Grid` | `Guides`, `Save` deshabilitado con nombre vacío), borrado contextual inline sin `window.confirm()`, corrección de tokens CSS reales (`tokens.css`) y `blobDb.hasLocal()` (`src/lib/idb.ts`, `librarySnapshot.ts`) para eliminar los `404` en `/x/store/blob/libver:*`.

## 4. Verificación

- `node scripts/map.mjs --write` + `node scripts/check-all.mjs` + `vitest run` sobre `task/ui-audit` tras el último cambio.
