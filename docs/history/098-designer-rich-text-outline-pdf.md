# 098: Designer — Rich Text, Outline navegable, PDF interactivo y pulido móvil/desktop

**Fecha:** 2026-12-19  
**Rama:** `task/rich-text` (worktree `ogs-rich-text`)

## Qué se implementó

### 1. Rich Text estilo Canva / Adobe Express + Auto-Markdown
- **Modelo y motor (`src/engine/shapeSpec.ts`, `src/engine/color/paintTypes.ts`, `src/engine/design/richText.ts`, `src/engine/design/textLayout.ts`, `src/engine/design/export.ts`):**
  - Propiedades semánticas en `TextExtras`: `headingLevel` (`H1–H6`), `listStyle` (`bullet | number | check`), `indent` (`0–6`), `href` (`https://`, `mailto:`, `#page:<id>`) y estilos por tramo en `TextRun` (`bold`, `italic`, `underline`, `strike`, `href`).
  - Auto-Markdown en vivo (`applyAutoMarkdown`): `# `..`###### `, `- `, `1. `, `- [ ] ` / `- [x] ` (por línea, preservando encabezados/cuerpo en bloques mixtos), `**bold**`, `*italic*`, `~~strike~~` y enlaces Markdown (preservando enlaces inválidos sin pérdida silenciosa).
  - Sangría por línea en edición (`indentSelectedLines`, `Tab` / `Shift+Tab` y botones de barra), checkboxes clicables directo en modo `Edit` (`toggleChecklistAtPoint`), y alineación consistente de `runs` y `indentOffsetPx` en canvas y exportación SVG.
- **Barra contextual unificada (`src/components/designer/TextQuickBar.tsx`, `TextQuickBar.css`, `ContextStrip.tsx`, `TextEditor.tsx`, `move.tsx`):**
  - Píldora deslizable unificada en `ContextStrip` inferior (`H1–H4/Body`, `B/I/U/S` limpiando `runs` en conflicto, popover `Align`, listas, indent/outdent, popover `Link` con validación y chips `#page:`, `− Size +`, `Color`, `Font`, `Weight`, `Clear`), con prioridad tipográfica en modo `edit`.
  - `autoSelect` activo por defecto (`true`) y tolerancia de arrastre interior (`pickHandle`) para cajas de texto pequeñas.
  - Eliminación del warning de React (`font` vs `lineHeight`) en `TextEditor.tsx` y cierre limpio de popovers con `Escape`.

### 2. Outline navegable y PDF interactivo
- **Panel `Outline` (`src/components/designer/OutlinePanel.tsx`, `OutlinePanel.css`, `LayersModule.tsx`):**
  - Pestañas `Layers | Outline` con extracción de la primera línea de cada encabezado visible por página; clic cambia de página, selecciona la capa y centra la cámara (`centerOn`).
- **Exportación PDF interactiva (`src/engine/color/pdfInteractive.ts`, `src/engine/color/pdfx4.ts`):**
  - Emisión de anotaciones `/Annot /Subtype /Link` (`/S /URI` externos y `/Dest [pageObj 0 R /Fit]` internos) y marcadores `/Outlines` en `/Catalog` con codificación UTF-16BE (`<FEFF...>`) para Unicode completo (tildes, `ñ`, emojis).

### 3. Ergonomía móvil y desktop (`Color Picker`, `MobileBottomSheet`, `Layers`)
- **Color Picker (`ColorChannels.tsx`, `ui.css`, `designer-connected.css`):** scrim transparente detrás del selector para evaluar colores reales sobre el lienzo y valores numéricos H/S/L/A (y R/G/B/A) alineados en columna vertical junto a cada slider.
- **`MobileBottomSheet` (`MobileBottomSheet.tsx`, `designer-mobile-dock.css`, `studio-polish.css`):** arrastre libre de altura por mouse/touch sin rebote con limpieza de listeners en unmount, plegado de tarjeta en `×` preservando la barra de 7 módulos + botón `×` flotante translúcido, y persistencia de módulo/estado plegado.
- **`Layers` (`LayersModule.tsx`, `right-panel-modular.css`, `designer-mobile-dock.css`):** desplegable `+ Add ▾` (Raster/Vector/Text) + `Merge`/`Group` promovidos en barra; en móvil, layout translúcido de 2 columnas inspirado en ibisPaint (tarjetas alineadas a la izquierda con `Opacity · Blend` + rail vertical derecho + barra `Opacity`/`Blend` en la zona del pulgar) y `Outline` a ancho completo.

## Auditorías y verificación
- **Doble auditoría Helium (High):**
  - `helium-rt-kiss` (KISS, arquitectura, guardrails, PDF Unicode, CSS, listeners).
  - `helium-rt-qa` (recorrido adversarial E2E y visual en móvil `430×844` y desktop `1280×800`).
- Todos los hallazgos **P0 y P1** fueron reparados y reverificados visualmente con cero `console.error` / `pageerror`.
- **Checks y tests completos:**
  - `node scripts/map.mjs --write` (`129` contratos, incluye `designer-rich-text-outline-pdf`).
  - `node scripts/check-all.mjs`: **22/22 PASS**.
  - `npm test` (`vitest run`): **909/909** suites ejecutables PASS (`6,471` tests PASS, `5` skipped, `5` expected fail).
