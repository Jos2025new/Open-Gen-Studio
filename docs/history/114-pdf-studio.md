# 114 — PDF Studio: edición PDF con texto editable, motor lossless, herramientas de agente y mejoras de Designer (2026-12-27)

Rama: `task/pdf-studio`

## Objetivo
Dotar a **Designer** y al **agente** de soporte avanzado de edición y manipulación de PDFs al nivel de herramientas dedicadas (PDFCraft / GNOME Evince), 100 % local-first en JS/TS (`pdf-lib` + `@pdf-lib/fontkit` + `pdfjs-dist`), sin dependencias externas de Python/poppler.

## Cambios principales
1. **Motor PDF estructural *lossless* (`src/engine/pdf/`):**
   - `pdfInspect.ts`: inspección en una sola pasada con `pdfjs-dist` (`inspectPdf`, `readPdfMetadataFromProxy`, `resolveOutlineNodes`, `groupPdfTextItemsToLines`), extracción de texto en orden de lectura separado por `\f` (`extractPdfText`), detección determinista de secciones/pestañas por `/Outlines` o páginas portadilla (`detectPdfSections`) y verificación de paridad página-a-página (`verifyPdfTextParity`).
   - `pdfOps.ts`: operaciones *lossless* reutilizando objetos/fuentes compartidas (`splitPdf`, `mergePdfs`, `extractPdfPages`, `organizePdfPages` con reorden/rotación/duplicado/eliminación, `updatePdfMetadata`, `stampPdfPages` respetando `CropBox` y rotación 0/90/180/270°, `buildTocPdf`, `parsePageRanges` con tope anti-DoS `500`, rechazo explícito de PDFs cifrados y `toWinAnsiSafe` NFC/CP1252).
2. **Importación editable en Designer y exportación buscable con fuente embebida:**
   - `pdfEditableImport.ts` + `importDocument.ts`: abre cada página PDF como una `Page` nativa de Designer con capas `TextLayer` editables agrupadas por líneas y columnas (`editable`, `hybrid` y `raster`), importando `/Outlines` y soportando rangos de páginas (hasta 100 por apertura).
   - `pdfSelectableExport.ts`: exporta documentos multipágina de Designer a PDF 1.7 con texto real seleccionable/buscable, embebiendo `Inter` TrueType (`CID TrueType`, `Identity-H`, `subset: true`) vía `@pdf-lib/fontkit` + `woffToSfnt`, particionado con `partitionLayersByPage`, soporte de `indent` y `listStyle`, y sin fugas horizontales de texto.
3. **12 comandos de agente ADR 0030 (`src/engine/pdf/pdf.commands.ts`):**
   - `designer.pdf.{inspect,extract_text,detect_sections,split,merge,organize,set_metadata,stamp,build_toc,verify,open_in_designer,export_searchable}`, más `designer.group.by_page` (`src/engine/design/commands.ts`), `pairs` en `designer.page.arrange` y `scaleContent` en `designer.page.resize`.
4. **Visor/Inspector PDF y mejoras de UX en Designer:**
   - `PdfPreviewPane.tsx` / `PdfPreviewPane.css` en `DocumentPreviewModal.tsx`: instancia `pdfjs` persistente con cancelación limpia de `RenderTask`, zoom sin deformación ni recorte, pestañas `Page` / `Text` (por líneas) / `Info & Outline`, `Split sections` (techo 100) y selector de modo/rango para Designer.
   - `PageEditOverlay.tsx` + `pageOps.ts`: `Scale content` activado por defecto (y desactivable) escalando texto, vectores y rasters vía `partitionLayersByPage`; barra anclada a la izquierda con tokens del tema (`var(--surface)` / `var(--text)`).
   - `PagesModule.tsx` + `icons.tsx`: menú `Arrange pages` con 5 íconos distintos (`Side by side` en pares de 2 con `Columns2`, `Horizontal stack` con `Columns3`, `Magazine spreads` con `BookOpen`, `Grid` con `LayoutGrid`, `Vertical stack` con `Rows3`) + exportación directa de PDF buscable.
   - `groups.ts` + `LayersModule.tsx`: `groupLayersByPage` en pasada única preservando capas `fx` arriba y estado `collapsed`, integrado en el botón `Group layers` y menú `…`.
   - `richText.ts` + `TextEditor.tsx` + `TextQuickBar.tsx`: `B/I/U/S` aplicado por rango seleccionado vía `runs[]` con backdrop espejo en vivo, sin spam de Undo al teclear, `adjustRunsForTextEdit` seguro en bordes y strip multilínea unificado en `applyAutoMarkdown` para listas numeradas y con viñetas.
   - `right-panel-modular.css`: modo empotrado (`is-flush`) opaco (`var(--bg-canvas)`) para evitar transparencias sobre el lienzo.

## Verificación
- **Auditorías:** 5 pases independientes (2 escépticos iniciales + 3 Neon finales: Generalista, Mejores Formas y DRY/KISS), con todas las correcciones P0/P1 integradas.
- **Pruebas visuales live (`dev:sandbox`, `127.0.0.1:5183`):** recorrido completo con PDF real multipágina (visor, split, importación editable, Arrange, Scale content, Group by page, negrita parcial en vivo, exportación buscable; 0 errores de consola).
- **Verificación externa nativa (Poppler/Evince Ubuntu):** `pdfinfo`, `pdffonts` (`Inter-Regular` `CID TrueType` `Identity-H` `emb: yes`, `uni: yes`), `pdftotext` (paridad 100 % byte-a-byte en split y doble ciclo de re-importación/re-exportación V1→V2) y `pdftoppm`.
- **Tests:** `npm test` (`check-all.mjs` 22/22 + Vitest `963/968` archivos — 5 skipped — y `6,939` tests en verde).
