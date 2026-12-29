# 117 — Motor de intercambio SVG/PDF pro: texto editable, códigos paramétricos, gradientes `objectBoundingBox` y paridad PDF (2026-12-29)

Rama: `task/engine-interchange` (worktree `ogs-engine-interchange`, sobre `deb46a66`).

## Qué cambió
1. **Texto SVG editable y round-trip lossless (`svgImport/text.ts`, `svgImport/textMeta.ts`, `svgImport/styles.ts`, `export.ts`, `textJustifySvg.ts`):**
   - `<text>` y `<tspan>` externos ahora se importan como `TextLayer` editables con `runs[]`, multilínea, `text-anchor` medido con Canvas 2D real, enlaces, `transform`, herencia computada en `px` de `font-size` (`%`/`em`), `display:none`/`visibility:hidden`, `writing-mode` CSS, `text-decoration` y omisión W3C SVG 2 de `fill="none"`. Fallback a raster reservado solo para casos no representables (`<textPath>`, escritura vertical, `dx` no cero, escaleras `y`/`dy`, `flowRoot`, `<tspan>` > 16 niveles o filtros complejos).
   - `docToSvg` emite `data-ogs-text` con huella canónica FNV-1a (`fp`) y marca subrayados/tachados con `data-ogs="text-deco"` para evitar `<rect>` sueltos al reimportar. Si un editor externo cambia texto, color, tamaño, fuente, posición o `transform`, `fp` se invalida y se importa el SVG estándar.
   - `objectClipboard.ts` (`pasteSvgText`) preserva capas de texto editables y remapea `codeSpec.textLayerId` usando `unionBox` + `estimateTextBox`.
2. **QR / códigos de barras y paths largos (`svgImport/codeMeta.ts`, `codes/codeImport.ts`, `svgImport/pathData.ts`, `svgImport/shapes.ts`, `svgImport/index.ts`):**
   - Códec único `data-ogs-code` sobre `DOMParser` (con fallback puro-Node acotado al subárbol y libre de comentarios XML), eliminando el parseo regex de `codeImport.ts`.
   - `docToSvg` emite `data-ogs-code` en capas vectoriales paramétricas; `svgImport` reconstruye `codeSpec` y remapea `textLayerId` estrictamente a capas `TextLayer` (nunca a vector ni a sí mismo).
   - `splitPathSubpaths` parte paths compuestos > 20 000 chars (p. ej. QRs externos) mediante sweep-line + Union-Find manteniendo atómicos los solapes (`nonzero` y `evenodd`) y preservando el `hint` completo si hay `clip-path`/`mask`/`filter`.
3. **Gradientes `objectBoundingBox` (`svgImport/gradients.ts`):**
   - Soporte nativo para `linearGradient` (con dirección exacta de isolíneas $(L_M^{-1})^T$ sobre $M = C \cdot B \cdot G$) y `radialGradient` uniforme en `objectBoundingBox` (default SVG 1.1/2).
4. **PDF buscable (`pdf/pdfSelectableExport.ts`):**
   - `drawNormalizedPath` pre-escala a `pt` y dibuja `drawSvgPath` a `scale = 1` (eliminando el doble escalado `0.75²` en `borderWidth` y `borderDashArray`), aplica `pathTransform` + `rot` + `scaleStroke`, y exporta capas de texto con runs visibles aunque la opacidad base sea `0`.

## Verificación y datos duros
- **Auditorías independientes:** 4 rondas de Neon High escéptico (`APROBADO` en `97d2f246`), auditoría KISS/DRY de Neon Medium y red-team adversarial de Helium Medium (todos los hallazgos resueltos y cubiertos en `79ea8640`).
- **Certificación live en Chromium real contra `dev:sandbox` (`127.0.0.1:5183`, `.sandbox/data`):**
  - Round-trip completo (`runs[]`, `bold:false`, `underline`, `listStyle:'bullet'`, QR, Barcode): `268 800 / 268 800` px idénticos en Canvas 2D real (`diffPx: 0`, `maxChannelDiff: 0`, `RMSE: 0` en viaje 1 y viaje 2).
  - Gradiente OBB diagonal con `transform="scale(4 1)"`: `75.9638°` (teórico $\arctan(4) = 75.9638^\circ$, error `0.0000°`).
  - QR externo masivo (`106 977 B`, ~2 640 subpaths `evenodd`): `28.1 ms`, 6 chunks (máx. `19 991 B`), `rasterized: 0`, huecos `evenodd` y `nonzero` verificados píxel a píxel en Canvas 2D.
  - PDF buscable + Ghostscript 96 DPI (`strokeWidth=16, dash=[2,2]`): paridad exacta `17 px` grosor / `32 px` dash en `rect` plano, `rect rx=1` y `path` desplazado.
- **Suite completa:** `npm run check` **22/22 PASS**; `vitest run` completo **971/971 archivos ejecutados** (**7 012/7 012 tests PASS**, 5 expected fail, 5 skipped preexistentes).
