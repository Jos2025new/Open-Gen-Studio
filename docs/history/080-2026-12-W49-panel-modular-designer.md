# 080 · Panel modular derecho/izquierdo, cámara, Conversation y auditoría UI/UX de Designer (2026-12-01)

Base `4c8c7027` → `task/right-panel-modular` (`451a3063` + este cierre documental), integrado en `main` por avance rápido en `ogs-merge`. Auditoría y evidencia: [informe consolidado](../audits/designer-ui-ux-2026-12-01/informe.md) y [resolución y verificación](../audits/designer-ui-ux-2026-12-01/resolucion.md). Evidencia del cierre, no estado actual.

## Objetivo

Reemplazar el panel lateral fijo de Designer por un inspector modular personalizable (lado derecho o izquierdo, riel interno/externo, módulos apilables/colapsables/redimensionables y flotantes), unificar cámara (`Navigator` + `ZoomPill` + herramienta `Zoom (Z)`), separar `Conversation` y `Create` sin mover la barra de herramientas, y cerrar las auditorías de UX/UI y pruebas ciegas antes de integrar en `main`.

## Qué quedó en `main`

- **Panel modular y navegación de cámara (`PanelRail.tsx`, `PanelModuleCard.tsx`, `LayersPanel.tsx`, `LayersModule.tsx`, `PropertiesModule.tsx`, `PanelExtraModules.tsx`, `NavigatorModule.tsx`, `ZoomPill.tsx`, `panelModules.ts`, `fitView.ts`, `stageState.ts`):**
  - Riel vertical con reordenamiento, colapso/hover-peek, alternancia de lado (`Left`/`Right`) y posición de riel (`Inner`/`Outer`), restauración de layout y módulos flotantes con pin sólido, orden Z compartido (`41..52`) y clamp solo en render (sin sobrescribir coordenadas en `window.resize`).
  - Asas de redimensionado (acopladas y flotantes) accesibles por teclado (`tabIndex={0}`, flechas, `Home`, atributos ARIA).
  - `NavigatorModule` con vista previa, zoom, rotación, espejo (`flipX`/`flipY`) y estado claro de reglas/guías cuando la cámara está transformada.
  - `ZoomPill` en TopBar o Corner preservando `fitMode`/`fitRefZoom` por documento (`docFitState`), `Reset orientation` sin alterar el zoom manual, herramienta `Zoom (Z)` y `fitView`/`fitWidthView` con compensación exacta de pivote rotado y espejo (`rotate(θ) scale(sx, sy)`).
  - `Effects (FX)` con catálogo directo sobre la capa activa (sin auto-seleccionar otra capa FX) y delegación sin editores duplicados en `PropertiesModule` (`fxOpen`/`transformOpen` desde `LayersPanel`, enlaces clicables incluso en capas bloqueadas).
- **Barra de herramientas, `Conversation` y `Create` (`ToolPalette.tsx`, `ToolDock.tsx`, `NodeSide.tsx`, `Composer.tsx`, `ComposerOptions.tsx`, `conversation.ts`, `TextResult.tsx`, `assetActions.ts`, `Popover.tsx`):**
  - `Toolbar position` (`Bottom`/`Left`/`Right`) y `Zoom control` movidos al Centro de Control superior (`☰•`), conservando `+ Control center` también en la barra lateral (`Left`/`Right`) y abriendo popups hacia la izquierda (`left-start`) cuando la barra está a la derecha.
  - `+ → Agent`, `+ → Create → Image`, `Create`, `focusComposer` y `attachFiles` abren y enfocan `Conversation`/`Create` inline sin cambiar `designerDock` a `'prompt'` ni desplazar la toolbox.
  - `Conversation` flotante y acoplado respeta `.designer-side`, `.layers-panel` y la barra inferior (incl. layout de 3 columnas inspector izquierdo + barra centrada + `Conversation` acoplado), preserva borrador/pin/rect en `useDesignerChatUi`, muestra `<AttachStrip />`, protege el borrador ante rechazos del motor sin romper `Promise<void>` de `sendAgentMessage`, y recibe `Use as prompt` en modo Agent.
- **Coherencia UI y pulido (`CanvasSize.tsx`, `DocBackgroundChoice.tsx`, `QuickSettings.tsx`, `tool-dock.css`, `right-panel-modular.css`, `node-side.css`, `designer.css`):**
  - Fondo transparente reversible (`null ↔ '#ffffff'`) en `CanvasSize` y `DocBackgroundChoice`; `strokeWidth` coherente en `QuickSettings` (`0 px` sin trazo); footer de `Layers` con `flex-wrap: wrap`; tooltips ocultos sobre popovers abiertos (`[aria-expanded="true"]`); barra rápida de `Brush` sin comprimir `Flow`; inspector izquierdo a `800×600` y `≤540 px` sin tapar la barra ni caer debajo del lienzo.

## Verificación y auditoría

- **Checks estáticos y contratos:** `node scripts/check-all.mjs` **22/22 PASS** (`tsc`, `safeguards`, `protected`, `docs`, `sizes`, `css-units`, `dead-exports`, `map`, etc.).
- **Suite completa de `vitest` (806 archivos / 5.721 tests):** **800/801 archivos activos PASS (5.713 tests PASS)**, 5 omitidos y 5 fallos esperados (incl. nuevas suites `tests/right-panel-modular.test.ts`, `tests/right-panel-fixes.test.ts` y `tests/designer-audit-fixes.test.ts`, más `tests/library-kits-autosave.test.ts` y `tests/fit-view.test.ts`). Único fallo ajeno y preexistente de `main`: carrera de `unlink` en `tests/external-cli-uploads.test.ts:93`.
- **Auditorías y pruebas en navegador (`dev:sandbox`, `127.0.0.1:5183`):** auditoría de 11 hallazgos de Codex/GPT + revisión independiente de código + verificación dirigida en navegador (`800×600`, `540×700`, `1280×800`) + evaluación ciega post-fix, con capturas WebP archivadas en `docs/audits/designer-ui-ux-2026-12-01/capturas/`.
