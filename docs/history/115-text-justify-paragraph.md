# 115 — Justificación y párrafo estilo Illustrator en Designer (2026-12-27)

Rama: `task/text-justify`

## Objetivo
Complementar PDF Studio (114) con justificación tipográfica y ajustes de párrafo estilo Illustrator en **Designer**, coherentes en canvas, SVG, contornos y PDF seleccionable, sin ensuciar documentos antiguos y manteniendo la interfaz discreta y contextual.

## Cambios principales
1. **Tipos y contrato (`src/engine/shapeSpec.ts`, `src/engine/types.ts`, `src/engine/design/layer.commands.ts`):**
   - `TextAlign` ampliado a `'left' | 'center' | 'right' | 'justify-left' | 'justify-center' | 'justify-right' | 'justify-all'` (compatible con documentos existentes).
   - Ajustes opcionales en `TextExtras` / `TextLayer`:
     - `justification?: { wordSpacing?, letterSpacing?, glyphScale?, autoLeading?, singleWord? }` (defaults implícitos `[80,100,125]%`, `[-5,0,5]%`, `[97,100,103]%`, `120%`, `'left'`).
     - `paragraph?: { indentLeft?, indentRight?, firstLine?, spaceBefore?, spaceAfter? }` (en `pt`, default `0`).
   - Esquema zod de `designer.layer.add_text` y `designer.layer.set` ampliado con los 7 valores de `align`, `justification` y `paragraph` estrictos.
2. **Motor puro compartido (`src/engine/design/textJustify.ts`):**
   - Distribución de espacio sobrante en orden estricto: espacio entre palabras `[mín, ópt, máx]`, luego entre letras (`%` de `fontSize`), luego escala horizontal de glifo (`%`). Compresión simétrica cuando el óptimo excede el ancho.
   - Si tras agotar los tres rangos sigue faltando espacio, marca `violation: true`; solo desborda en espacios entre palabras si los tres rangos no están explícitamente bloqueados (`min === opt === max`).
   - La última línea de cada párrafo nunca se estira salvo en `justify-all`.
   - `cleanJustification` / `cleanParagraph` devuelven `undefined` cuando coinciden con los valores por defecto para no ensuciar documentos.
   - Sanitización defensiva ante `NaN`, `Infinity`, rangos invertidos, líneas vacías, palabra única, carácter único y anchos mínimos.
3. **Renderizado y exportación coherentes:**
   - `src/engine/design/textLayout.ts`: `layoutText` añade `lineMeta` con sangrías (`indentLeft`, `indentRight`, `firstLine` negativa/colgante) y espacio entre párrafos (`spaceBefore + spaceAfter` en `pt→px` entre párrafos consecutivos). `drawText` y `decorationRects` dibujan justificado y `runs[]` (B/I/U/S/color) alineados al mismo borde derecho.
   - `src/engine/design/textJustifySvg.ts` + `src/engine/design/export.ts`: `renderTextSvg` extraído para mantener `export.ts` < 30 KB; conserva intacto el SVG legado de `left|center|right` sin párrafo/runs y usa `word-spacing`, `letter-spacing` compensado (`wordSpaceDeltaForLetterSpacing`), `<g transform="translate(...) scale(...,1)">` y `<tspan>` para runs mixtos.
   - `src/engine/design/exportText.ts`: `textPathData` replica justificación y sangrías en salidas a trazados (PDF/X-4).
   - `src/engine/design/richText.ts`: `toggleChecklistAtPoint` respeta `lastLineAlignOf` y sangrías de párrafo.
   - `src/engine/pdf/pdfSelectableExport.ts`: envuelve con sangrías/espacios en `pt`, justifica palabra a palabra (compatible con fuentes CID TrueType Unicode, evitando el límite `Tw` de ISO 32000-1 §9.3.3) y aplica escala horizontal con `concatTransformationMatrix`. `wrapPdfText` en `pdfOps.ts` pasa a helper privado.
   - `src/engine/pdf/pdfEditableImport.ts`: detecta párrafos justificados (`>= 3` líneas, ≥ 2 líneas interiores con ≥ 2 palabras y bordes izq/der dentro de tolerancia) e infiere `justify-left`, `justify-center` o `justify-right`.
4. **UI discreta y contextual:**
   - `src/components/designer/TextQuickBar.tsx` + `TextQuickBar.css`: popover de alineación de 7 opciones con glifos estilo Illustrator; enlace `"Justificación…"` visible solo en modos `justify-*` → popover compacto con vista previa en vivo y undo (`patchLayer`), `Restablecer` y `Interlineado auto.` sincronizado con `lineHeight`.
   - `src/components/designer/JustificationPopover.tsx` + `PropertiesModule.tsx`: sección `Párrafo (pt)` visible solo con capa de texto seleccionada.
   - `TokenFields.tsx`, `ToolSettingsFields.tsx` y `TextEditor.tsx`: ampliados a los 7 `TextAlign`, con `textAlignLast` y sangrías CSS en edición en vivo.

## Verificación
- **Tests nuevos (`tests/text-justify.test.ts` + `tests/text-justify-ui.test.tsx`):** 16/16 en verde (orden de distribución, bloqueo estricto, compresión, última línea vs `justify-all`, palabra/carácter único, línea vacía, ancho mínimo, valores extremos/invertidos, `runs[]` mixtos en canvas/SVG, zod, export PDF seleccionable, import PDF justificado vs ragged, y UI contextual).
- **Suites relacionadas:** 12/12 archivos (`97/97` tests) en verde.
- **Checks:** `npm run map` (129 contratos) y `npm run check` (`22/22` en verde, `css-units`, `sizes`, `dead-exports`, `docs`, `tsc`, `hooks-lint`).
- **Prueba visual live (`dev:sandbox`, `127.0.0.1:5183`):** Playwright headless verificando menú de 7 alineaciones, popover `"Justificación…"`, sección `Párrafo (pt)` en `Properties` con sangría izquierda/primera línea/espacio después en vivo sobre el canvas; `0` errores de consola; sandbox detenido al terminar.

## Deudas / fuera de alcance
- Separación silábica (hyphenation), composición multilínea (Knuth-Plass) y soporte en Composer/Docs quedan fuera de alcance.
- `pdfSelectableExport.ts` aún no subdivide un mismo `TextLayer` por `runs[]` (B/I/color parcial en PDF buscable), aunque sí conserva la geometría justificada y las sangrías/espacios de párrafo.
- `spaceBefore`/`spaceAfter` actúan entre párrafos consecutivos (`pi > 0`), no antes del borde superior ni tras el borde inferior del marco de texto.
