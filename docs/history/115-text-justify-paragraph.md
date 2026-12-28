# 115 — Justificación y párrafo estilo Illustrator en Designer (2026-12-27)

Rama: `task/text-justify`

## Objetivo
Complementar PDF Studio (114) con justificación tipográfica y ajustes de párrafo estilo Illustrator en **Designer**, coherentes en canvas, SVG, `svg2pdf`, contornos PDF/X-4 y PDF seleccionable, sin ensuciar documentos antiguos y manteniendo la interfaz discreta y contextual.

## Cambios principales
1. **Tipos y contrato (`src/engine/shapeSpec.ts`, `src/engine/types.ts`, `src/engine/design/layer.commands.ts`, `src/engine/planSteps/layer.ts`, `src/engine/agent/layerDoc.ts`):**
   - `TextAlign` ampliado a `'left' | 'center' | 'right' | 'justify-left' | 'justify-center' | 'justify-right' | 'justify-all'` (compatible con documentos existentes).
   - Ajustes opcionales en `TextExtras` / `TextLayer` (sin `autoLeading`, ya cubierto por `lineHeight`):
     - `justification?: { wordSpacing?, letterSpacing?, glyphScale?, singleWord? }` (defaults implícitos `[80,100,125]%`, `[-5,0,5]%`, `[100,100,100]%`, `'left'`).
     - `paragraph?: { indentLeft?, indentRight?, firstLine?, spaceBefore?, spaceAfter? }` (en `pt`, default `0`).
   - `layer.commands.ts` reutiliza `TEXT_ALIGNS`, usa `.finite()` y `.nullable()` para reset, hace **deep-merge** de `paragraph`/`justification` parciales sobre la capa actual y limpia defaults con `cleanJustification` / `cleanParagraph`.
   - `planSteps/layer.ts` y `agent/layerDoc.ts` actualizados con los 7 `align`, `justification` y `paragraph`.
2. **Motor puro compartido (`src/engine/design/textJustify.ts`):**
   - helper único `forEachSpacedPiece` (palabras con `/([ \u00a0]+)/` o grafemas vía `Intl.Segmenter`, excluyendo `\u2003` y el espacio tras viñeta con `listMarkerEnd`), compartido por canvas, SVG, `exportText`, PDF/X-4 y PDF seleccionable.
   - `applyTier` unifica expansión y compresión en orden estricto: palabras `[mín, ópt, máx]%` → letras `%` de `fontSize` → escala horizontal de glifo `%`.
   - Última línea conserva los valores **óptimos** sin estirarse salvo `justify-all`.
   - Tier 4 respeta rangos bloqueados (`wordSpacing` con `wMax > wMin` y `singleWord: 'full'` desbordando en letras si `lMax > lMin`).
   - `cleanJustification` y `cleanParagraph` omiten campos iguales al default y devuelven `undefined` si no hay cambios.
3. **Renderizado y exportación coherentes:**
   - `src/engine/design/textLayout.ts`: exporta `hasStyledRuns`, `runFont`, `splitLineRuns`, `lineOffsetInRaw` (sin copias en SVG/PDF). `layoutText` comprueba `w.trim()` antes de medir, mide anchos reales de `runs[]` (negrita/cursiva) al envolver y acota `leftInset >= 0` para que `firstLine` negativa no salga de `layerBox`.
   - `src/engine/design/textJustifySvg.ts` + `export.ts` + `exportJob.ts`: `word-spacing` directo (eliminada `wordSpaceDeltaForLetterSpacing`), `justifyMode: 'tspan'` en `format === 'pdf'` para paridad exacta en `svg2pdf.js` (que ignora `word-spacing`/`letter-spacing`), y `<g transform="translate(...) scale(...,1)">`. El SVG legado de `left|center|right` sin párrafo/runs queda intacto.
   - `src/engine/design/exportText.ts` + `src/engine/color/pdfx4.ts`: `textPathData` reutiliza `forEachSpacedPiece`/`needsJustifyTransform`; `pdfx4.ts` (`textOutlineOps`) se conecta a `layoutText` + `textPathData` con fallback seguro sin Canvas2D.
   - `src/engine/design/richText.ts` + `tools/move.tsx`: `clearTextFormattingPatch` limpia `paragraph`/`justification`; `toggleChecklistAtPoint` reutiliza `layoutText().lineMeta`.
   - `src/engine/pdf/pdfSelectableExport.ts`: reutiliza `PX_TO_PT`, emite **un único `BT...ET` por línea** con `Tc`/`Tz`/`TJ` (`font.encodeText`, compatible con fuentes CID TrueType Unicode de 2 bytes) y soporta `runs[]` parciales (negrita, cursiva, color, subrayado y tachado).
   - `src/engine/pdf/pdfEditableImport.ts`: eliminada la heurística rota de detección de justificado (los `\n` duros impedían el reflow real).
4. **UI discreta, en inglés y sin layout shift:**
   - `src/components/designer/TextQuickBar.tsx` + `TextQuickBar.css`: `AlignGlyph` compacto como tabla, un solo `.map` sobre `TEXT_ALIGN_OPTIONS` con separador antes de `justify-left`, y `"Justification…"` movido al **pie del popover de alineación** (solo en `justify-*`, cero layout shift en la barra).
   - `src/components/designer/JustificationPopover.tsx`: `NumCell` con borrador local mientras hay foco (no reordena ni pisa hermanos al teclear), `Escape` revierte de verdad (`cancelledRef`), y `useEditHistory` sobre `openHistoryGroup` (1 solo paso de Undo al confirmar; 0 pasos si no cambió).
   - `src/components/designer/ParagraphSection.tsx` + `PropertiesModule.tsx`: sección `Paragraph (pt)` plegada por defecto cuando `isDefaultParagraph`.
   - `TokenFields.tsx`, `ToolSettingsFields.tsx` (`TEXT_ALIGN_OPTIONS` con etiquetas legibles) y `TextEditor.tsx` (sin `+ 0.3 * fontSize` cuando `width > 0`).

## Verificación
- **Checks:** `npm run map` (129 contratos) y `npm run check` (`22/22 PASS`: `tsc`, `safeguards`, `protected`, `docs`, `sizes`, `test-discovery`, `media-literals`, `dead-exports`, `engine-structure`, `budget-verdict`, `paid-send`, `css-units`, `gui`, `functions`, `commands`, `node-descriptors`, `graph-writes`, `node-drag`, `agent-owner`, `hooks-lint`, `it-fails`, `map`).
- **Vitest completo:** `964 passed | 5 skipped | 1 failed` (`6,953 passed | 5 expected fail | 5 skipped`, único fallo esperado `tests/media-schema-parity.test.ts` por el hash publicado de `TOOLS`/`commands`); tras actualizar los hashes y re-ejecutar `media-schema-parity.test.ts` (`3/3 PASS`), resultado efectivo **965/965 activos (`6,954 passed`, 5 skipped, 0 fallos)**, incluidos los 15/15 tests de regresión de `text-justify.test.ts` y `text-justify-ui.test.tsx`.
- **Prueba visual live (`dev:sandbox`, `127.0.0.1:5183`):** Playwright headless verificó menú de 7 alineaciones sin layout shift en la barra, `"Justification…"` al pie del popover en modos `justify-*`, popover inglés (`Word spacing`, `Letter spacing`, `Glyph scale` `[100,100,100]`, `Single word`), `Paragraph (pt)` plegado por defecto y expandible con sangría/espacio en vivo sobre canvas; `0` errores de consola; puerto 5183 detenido al acabar.

## Deudas / fuera de alcance
- Separación silábica, composición multilínea (Knuth-Plass) y soporte en Composer/Docs quedan fuera de alcance.
- `spaceBefore`/`spaceAfter` actúan entre párrafos consecutivos (`pi > 0`), no antes/después de los bordes del marco de texto.
