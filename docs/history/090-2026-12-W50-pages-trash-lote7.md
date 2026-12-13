# 090 · Designer: Pages (lienzo infinito), Papelera, Lote 7 y cierre de `task/designer-menus` (2026-12-13)

Continuación y cierre de [089](089-2026-12-W50-designer-menus.md) en la rama `task/designer-menus` (sin fusionar en `main` hasta confirmación del usuario). No toca archivos de [persistencia protegida](../persistencia-protegida.md) ni `data/`.

## 1. Pages al estilo Inkscape (Lote 6b)

### Spike medido (A: World Box vs B: Viewport Composition)
Medido en `ogs-dm-lienzo` (`task/dm-lienzo-a` vs `task/dm-lienzo-b`) sobre 1 documento, 10 pages (1080×1080, gap 20 px), 200 formas vectoriales, 20 capas raster y objetos fuera/mitad fuera de página:

| Métrica | A: World Box | B: Viewport Composition |
|---|---:|---:|
| Pan step (mediana 20, zoom 1.0) | 0.167 ms | 0.236 ms |
| Zoom step (mediana 20, 0.5→2.4) | 0.054 ms | 0.113 ms |
| Memoria pico zoom-in (fit 1 page, 150%) | 16,012,971 px (~64 MB) | **1,296,000 px (~5.2 MB)** |
| Escala efectiva a zoom 150% | 1.141 (degradada) | **1.500 (nítida)** |
| Capas dibujadas a zoom 150% (culling) | 41 / 41 | **5 / 41** |
| Export 1 page (con/sin fondo) | 1.007 / 0.394 ms | **0.366 / 0.093 ms** |
| Export 10 pages (con fondo) | 2.781 ms | **1.747 ms** |

**Decisión:** Arquitectura **B (Viewport Composition)** por memoria constante O(viewport), nitidez infinita a cualquier zoom y culling natural.

### Implementación (Fase 2)
- **Modelo y operaciones (sin migración):** `Page`, `page1?`, `pages?`, `activePageId?` en `docType.ts`; helpers en `pages.ts`; operaciones de 1 paso de undo en `pageOps.ts` (add, duplicate con/sin objetos, delete conservando ≥ 1 y dejando objetos en lienzo, rename, reorder, move con/sin objetos, resize, fit to box/content, set background, select).
- **Render y Stage:** `renderInfinite.ts` + `renderBlend.ts` (mantiene `render.ts` bajo 30 KB), `stagePages.ts` (papeles con sombra de 2 pasos, checkerboard por página, etiquetas/borde de página activa, `clipViewToPages` y `hidePages`), `fitBoxView` en `fitView.ts`, y `NavigatorModule.tsx` multi-página.
- **UI y herramientas:** `PagesStrip.tsx` (miniaturas proporcionales, `+`, menú `…` por página, teclado, toggles de vista), `DocPageActions.tsx` (`+` añade una page), snap a bordes/centros de todas las páginas (`snap.ts`), reglas relativas a la página activa (`StageRuler.tsx`), alineación a la página bajo la selección (`objectOps.ts`).
- **Exportación e interop SVG:** `pagesExport.ts` (un solo camino con documento temporal sintético: 1 page, todas las pages, objetos sin recorte con stroke/blur, con/sin fondo) y `pagesSvg.ts` (`<sodipodi:namedview>` + `<inkscape:page>` en export/import SVG, además de lectura de artboards de Illustrator).
- **Comandos del agente:** 10 comandos `designer.page.*` (`list`, `add`, `duplicate`, `delete`, `rename`, `move`, `resize`, `fit`, `set_background`, `select`) en `designerPages.commands.ts`.

## 2. Papelera de documentos
- `trashedAt?: number` en `DesignDoc` y `trashedDocs?: DesignDoc[]` en `Session`.
- `deleteDoc` mueve documentos a Papelera preservando sus buffers raster; `restoreTrashedDoc`, `purgeTrashedDoc` y `emptyDocTrash` en `docActions.ts`.
- Sección **Trash (N)** en `DocumentPicker.tsx` con restaurar, borrado definitivo con confirmación contextual y vaciar papelera (sin `confirm()` nativo).

## 3. Lote 7 y restos de portapapeles
- **Pathfinder y máscaras:** `trim`, `minusBack`, `crop`, `outline` y `divideObjectsBelow` en `shapeBoolean.ts` + `BooleanOps.tsx`; máscara inversa (`clipInverted`) en `clipGeometry.ts` y `clipMask.ts`.
- **Paletas y recoloreo:** `paletteRecolor.ts` (importación `.gpl`/`.json`/hex y vista previa no destructiva de recoloreo con aplicación en 1 paso de undo).
- **Cuadrículas y guías:** `layoutGrid.ts` + `drawGuides.ts` (cuadrículas de columnas/filas, cuadrícula por documento `doc.grid`, color de guías `guides.color`, guías desde un objeto `guidesFromBox`).
- **Restos de portapapeles:** `pasteSvgText` preserva opacidad, modo de fusión, visibilidad y grupos; `copyStyle`/`pasteStyle` añade parte `'text'` para capas de texto.

## 4. Enlaces vivos (Lote 8)
- **Colores globales:** `globalColors.ts` (`globalColors?` en `DesignDoc`, enlazados vía `fillToken`/`strokeToken`/`colorToken`/`backgroundToken`) y sección **Global colors** en `PalettePanel.tsx` (crear, enlazar, editar en vivo propagando a todo el documento, y desvincular sin perder el color).
- **Marcadores de plantilla (Placeholders):** `placeholders.ts` (`placeholder?` en `ShapeSpec`: `image` / `text`) y submenú **Template placeholder** en `ObjectContextMenu.tsx`.
- **Máscaras de degradado (Fade masks):** `gradientMask.ts` (`fadeMask?` en `LayerBase`, renderizado con `destination-in` en `renderInfinite.ts`) y submenú **Fade mask** en `ObjectContextMenu.tsx`.
- **Booleanas vivas (opt-in):** `liveBoolean.ts` (`liveBoolean?` en `ShapeSpec`: `createLiveBoolean`, `updateLiveBooleanSource`, `setLiveBooleanOp`, `expandLiveBoolean`, `releaseLiveBoolean`) y opciones **Live Union/Subtract/Intersect/Exclude**, **Expand live boolean** y **Release live boolean** en `ObjectContextMenu.tsx`.
