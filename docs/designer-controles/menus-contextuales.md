---
type: inventario
title: Menús contextuales y popovers
description: Los clics derechos del Designer (objeto, página, regla o guía, y muestras de color) y la lista de popovers que abren los botones.
tags: [designer, menus, popovers, contextual]
updated: 2026-12-13
related: [guias, selector-de-color, capas, barra-superior, lienzo-gestos]
---
# Menús contextuales y popovers

Hasta 2026-10-28 el Designer no tenía menú de clic derecho general (solo dos usos de `onContextMenu`: la regla y las muestras guardadas); desde `task/designer-menus` el escenario abre el menú del objeto y el de reglas y guías (filas siguientes). Las líneas con `archivo:línea` de abajo son del 2026-10-28. El resto de la página usa el menú nativo del navegador. Abajo van los dos, y a continuación todos los popovers abiertos por un botón, para que el reagrupado no pierda ninguno.

| Control | Dónde está hoy | Qué estado modifica | Cuándo aparece | Notas | Dónde quedaría en la propuesta | Estado | Mockup |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Clic derecho en un objeto | Escenario (`Stage.tsx`, `ObjectContextMenu.tsx`) | Orden, recorte, booleanas, grupo, portapapeles y Assets (ver [designer-menus](../features/designer-menus.md)) | Clic derecho sobre una forma | `Arrange`, `Clipping`, `Boolean`, `Group`/`Ungroup`, `Copy` (`Copy object`, `Copy as PNG`, `Paste object` = Ctrl+V desde el portapapeles del sistema, `Copy properties`, `Paste properties` › All/Fill/Stroke/Effects), `Change object…`, `Save to Assets`; el SVG copiado viaja como texto; caparazón `ContextMenuShell` | Igual que hoy | se conserva | no dibujado |
| Clic derecho en una regla o una guía | Reglas y guías del lienzo (`GuideContextMenu.tsx`) | `Guide properties…`, `Save guides as template`, `Delete guide`, `Clear all guides` (2026-12-12; antes borraba todas las guías al instante) | Reglas visibles | `Clear all guides` queda desactivado sin guías | Igual que hoy | se conserva | no dibujado |
| Iconos `+` y `…` de la página | Esquina superior derecha de la página (`DocPageActions.tsx`) | Nueva mesa de trabajo y acciones del documento | Hay documento | No es clic derecho; usa el mismo caparazón de menú | Igual que hoy | se conserva | no dibujado |
| Clic derecho en una muestra guardada | Selector de color (`InlineControls.tsx:61`) | `removeSwatch` (la quita de `ui.swatches`) | Muestra guardada (no las recientes) | Sin menú ni confirmación; detalle en [[selector-de-color]] | Igual que hoy | se conserva | no dibujado |
| Popover Snap | Barra Edit (`SnapControl.tsx:17`) | Casillas de snap ([[alinear-editar]]) | Tool = move | 220 px, `bottom-start` | Igual que hoy | se conserva | no dibujado |
| Popover Transform | Barra Edit y Edit card (`ToolSettings.tsx:129`) | Espejo y giro ([[alinear-editar]]) | Con selección | 220 px | Igual que hoy | se conserva | no dibujado |
| Popover Shape (parámetros) | Tira contextual (`ShapePaint.tsx:101`) | `PrimFields` ([[tira-contextual]]) | Forma con parámetros | 240 px | Igual que hoy | se conserva | no dibujado |
| Popover del selector de color | Cualquier `InlineColor` (`InlineControls.tsx:51`) | Color, alfa, tipo, paradas ([[selector-de-color]]) | Siempre que haya un color | Muestra recientes y guardadas | Igual que hoy | se conserva | no dibujado |
| Popover New layer | Barra de capas (`LayersPanel.tsx:230`) | Crea capa ([[capas]]) | Siempre | 180 px | Igual que hoy | se conserva | no dibujado |
| Popover Filters and effects | Barra de capas (`FxPanel.tsx:35`) | Crea FX ([[fx]]) | Siempre | 260 px | Igual que hoy | se conserva | no dibujado |
| Popover Layer operations | Barra de capas (`LayersPanel.tsx:305`) | Operaciones sobre la capa raster ([[capas]]) | Capa raster no bloqueada | 320 px; formulario `OpForm` con «atrás» | Igual que hoy | se conserva | no dibujado |
| Popover More layer actions | Barra de capas (`LayersPanel.tsx:245`) | Merge down, Rasterize, Group, Restore ([[capas]]) | Hay capa | 220 px, abre hacia arriba | Igual que hoy | se conserva | no dibujado |
| Popover del editor FX | Fila FX (`FxPanel.tsx:105`) | Editor FX ([[fx]]) | Doble clic en fila FX | 300 px | Igual que hoy | se conserva | no dibujado |
| Popover Change editable-stroke limit | Bajo capa raster (`RasterLimitControls.tsx:39`) | `paintLimitDisabled` ([[capas]]) | Raster con trazos editables | Confirmación contextual (sin `confirm()` nativo) | Igual que hoy | se conserva | no dibujado |
| Popover Confirm painting on this layer | Cabecera del panel (`RasterLimitControls.tsx:55`) | Aprobación de pintura ([[capas]]) | Capa raster pendiente | 320 px | Igual que hoy | se conserva | no dibujado |
| Popover Painting on a layer with editable strokes | Junto al clic (`DrawingChoice.tsx:32`) | Elección Drawing/Design ([[propiedades]]) | Pintar con trazos editables | 340 px | Igual que hoy | se conserva | no dibujado |
| Popover Document presets | Barra superior (`DesignerWorkspace.tsx:86`) | Nuevo documento ([[documentos]]) | Siempre | — | Igual que hoy | se conserva | no dibujado |
| Popover Save to Library | Barra superior (`DesignerWorkspace.tsx:118`) | `Image / Editable` ([[documentos]]) | Hay documento | 300 px | Igual que hoy | se conserva | no dibujado |
| Popover Export format | Barra superior (`DesignerWorkspace.tsx:114`) | Exportación ([[documentos]]) | Hay documento | — | Igual que hoy | se conserva | no dibujado |
| Popover Canvas size | Barra superior (`CanvasSize.tsx:85`) | Tamaño ([[tamanos]]) | Hay documento | 250 px | Igual que hoy | se conserva | no dibujado |
| Popover Import from chat | Barra superior izquierda (`ImportFromChat.tsx:64`) | Importar imágenes ([[documentos]]) | Imágenes pendientes | 360 px | Igual que hoy | se conserva | no dibujado |

## Enlaces

- [[guias]] · [guias.md](guias.md)
- [[selector-de-color]] · [selector-de-color.md](selector-de-color.md)
- [[capas]] · [capas.md](capas.md)
- [[barra-superior]] · [barra-superior.md](barra-superior.md)
- [[lienzo-gestos]] · [lienzo-gestos.md](lienzo-gestos.md)
- [[README]] · [Índice](README.md)
