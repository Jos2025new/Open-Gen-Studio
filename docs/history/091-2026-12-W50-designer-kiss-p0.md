# 091 · Designer: Blindaje KISS P0/P1 multipágina (auditoría 5×Hydrogen → 2×Neon → Sonnet → Opus, 2026-12-14)

Trabajo en el worktree `ogs-designer-kiss-p0/`, rama **`task/designer-kiss-p0`** sobre `main` (`daa9adca`), sin `push` ni fusión automática. No se tocó `ogs-merge/`, `Open_Gen_Studio/`, `data/` ni archivos de persistencia protegida.

## 1. Contexto
Tras fusionar `089`–`090`, una auditoría KISS en 4 pasos (5 agentes Hydrogen sobre los últimos 50 commits → 2 síntesis independientes con Neon → cruce ciego por Sonnet → priorización estratégica por Opus) destapó un patrón común: costuras heredadas del mundo «1 página en `(0, 0, doc.width, doc.height)`» y contratos de bloqueo/selección incompletos.

## 2. Cambios aplicados

### Proyección multipágina única (P0)
- **SVG/PDF en `ExportPanel` y `docToSvg` (`src/engine/design/export.ts`, `src/engine/design/exportJob.ts`):** `buildSvg` usa `box` del `viewport` o `activePageOf(doc)` tanto para el fondo como para `<clipPath id="page">` (antes recortaba en `(0, 0, doc.width, doc.height)`, produciendo SVG y PDF/X-4 vacíos al exportar Página 2 desde `ExportPanel`); `rasterLayout` toma el fondo de `activePageOf(geometry.doc)` cuando `settings.background` es el del documento.
- **Importación SVG multipágina (`src/engine/design/svgImport/index.ts`, `rasterize.ts`):** `importSvg` une todas las `<inkscape:page>` / artboards con las dimensiones de `walked` antes de rasterizar (`RasterPageBounds` con `x?`/`y?`), evitando descartar textos, imágenes o filtros en páginas 2..N fuera del `viewBox` de Página 1.
- **Soft-proof LUT + contorno único (`src/components/designer/stageCanvas.ts`):** el LUT de soft-proof/gamut calcula su rectángulo desde `pagesBounds(doc)` (cubre Página 2 y Página 1 desplazada) y se elimina el doble trazado redundante de contorno en documentos de 1 página.

### Integridad de datos y selección (P0 / P1-alto)
- **Máscaras de píxeles en plantillas (`src/engine/design/doc.ts`, `src/engine/libraryTemplate.ts`):** `cloneLayer(layer, { keepPixelIds?: boolean })` permite que `applyTemplateToPage` conserve el `pixelMask.id` recién remapeado por `remapDoc` (evitando máscaras rotas y blobs huérfanos en IDB).
- **Booleanas vivas con recorte (`src/engine/design/liveBoolean.ts`):** `recomputeLiveBoolean` y `releaseLiveBoolean` preservan `clipBy` y `clipInverted`.
- **Shape Builder multicapa (`src/engine/design/shapeBuilder.ts`):** `replaceAcross` reconstruye `objectPicks` agrupando por `owner.get(id) ?? topLayer` en vez de colapsar formas no tocadas de otras capas sobre `topLayer`.

### WYSIWYG FX en lienzo infinito y contratos de motor (P1)
- **FX en `renderInfinite.ts`:** `fxPadOf` lee los parámetros reales de `op.params` (`amount`/`blur`/`radius`/`size`/`x`/`y`) para expandir la caja y la ventana de recorte del viewport antes de aplicar `mixFx` (evitando sombras/blur cortados en el borde al hacer pan), limita `acc` con `FX_MAX_PX` y pinta el papel de las páginas visibles antes de los FX `below`.
- **Contratos de edición y paridad:**
  - `placeGuide` (`src/engine/design/guides.ts`) bloquea mover guías existentes (`index != null`) cuando `guidesLocked()` está activo, manteniendo la creación de guías nuevas (Illustrator/Inkscape).
  - `uneditablePicks` / `layerOfShapes` (`src/engine/design/commandPicks.ts`) rechazan formas con `shape.locked` o `shape.hidden`; `designer.shape.invert_clip` (`designerShapeOps.commands.ts`) valida vía `layerOfShapes` antes de llamar a `setObjectPicks`.
  - `bindSelectionGlobalColor` (`globalColors.ts`) omite formas bloqueadas/ocultas, mientras `updateGlobalColor` mantiene la actualización de swatches globales sobre objetos bloqueados (Illustrator/Figma).
  - `paletteRecolor.ts` omite formas bloqueadas/ocultas e incluye `layer.strokes` y fondos de `pagesOf(doc)` (páginas 2..N).
  - `SnapSession` (`snapSession.ts`) filtra `layoutGrids` por páginas visibles en `view` y reserva una cuota propia de líneas para capas (evitando inanición con 10 páginas × 2 grillas).
  - `knifeCut` (`knifeCut.ts`) conserva selecciones explícitas en capas no tocadas por el corte.

## 3. Pruebas y verificación
- **Suite hostil multipágina (`tests/designer-multipage-hostile.test.ts`, 11 casos RED → GREEN):** cubre `docToSvg`/`exportPlan` en Página 2, `importSvg` multipágina, `applyTemplateToPage` con `pixelMask`, `liveBoolean` con `clipBy`/`clipInverted`, `Shape Builder` multicapa, `drawDocInfinite` FX en borde de viewport, contratos `guidesLocked`/`shape.locked`/`globalColors`/`paletteRecolor`, `invert_clip`, `SnapSession` y `knifeCut`.
- **Verificación:** `node scripts/check-all.mjs` **22/22 PASS**; regresión de 13 suites (`67/67` tests PASS, incluyendo `ui5-block4` y `dm-r3b-page-objects`); captura visual en `dev:sandbox` (`127.0.0.1:5183`) guardada en `../capturas-designer-menus-20261214/kiss-p0-after/`.
