# 092 · Designer: Higiene de IDs (`D71–D80`), PDF/X-4 multipágina (`D76`) y B4 `ExportPanel` (2026-12-16)

Trabajo en el worktree `ogs-b4-export/`, rama **`task/b4-export`** sobre `main` (`6c70deb1`), sin `push` ni fusión automática. No se tocó `ogs-merge/`, `Open_Gen_Studio/`, `data/` ni archivos de persistencia protegida.

## 1. Contexto
Tras verificar `main` (`6c70deb1`) con `npm run typecheck`, `npm run lint`, `check-all.mjs` (22/22), `vitest run` completo (897/904 PASS + 5 skipped; los 2 timeouts por carga de CPU pasaron 25/25 en aislado) y una auditoría independiente de Claude Sonnet 5.5 (`MAIN SANO: CON OBSERVACIONES`), se ejecutó el cierre de higiene y el bloque de exportación multipágina (**B4 + D76**).

## 2. Cambios aplicados

### Higiene documental (`D60–D69` duplicados → `D71–D80`)
- **`docs/pendientes-designer.md`:** renumerados los 10 pendientes nuevos que colisionaban con IDs históricos de noviembre (`D60–D64` de 2026-12-13 → `D71–D75`; `D65–D69` de 2026-12-15 → `D76–D80`), corregida la ruta `src/engine/color/pdfx4.ts` y marcado **`D76`** como resuelto.
- **`docs/history/089-2026-12-W50-designer-menus.md` y `091-2026-12-W50-designer-kiss-p0.md`:** actualizadas las referencias a los nuevos IDs.

### Motor PDF/X-4 multipágina (`D76`) y fondo de página activa
- **`src/engine/color/pdfx4.ts`:** `exportDocToPdfX4` proyecta por defecto `activePageOf(doc)` (en lugar de `doc.width`/`doc.height` de Página 1) y añade `pageId?: string` y `allPages?: boolean`. Cada página emite su propio `MediaBox`, `BleedBox`, `TrimBox`, fondo `page.background`, recorte al sangrado en multipágina/offset, traslación de coordenadas de mundo `(-page.x, +page.y)` y `BBox` de `Form XObject` ajustado al espacio de página.
- **`src/engine/color/pdfx4Geometry.ts`:** `browserRasterizeFx` pasa `unclipped: true, viewport: req.box` y `pageBackground` a `drawDoc` para que FX en Página 2..N no se recorten al origen de Página 1.
- **`src/engine/design/pdfx4.commands.ts`:** `designer.export.pdfx4` acepta `all_pages?: boolean` y `page_id?: string` (compatible hacia atrás).
- **`src/engine/design/exportJob.ts`:** `withActivePageBackground` actualiza también `pages` de la página activa en `renderDoc` cuando el usuario fuerza fondo transparente (`null`) o un color custom en Página 2; `renderOutput` propaga `allPages: settings.pdfxPages === 'all'` a `exportDocToPdfX4`.

### B4 · `ExportPanel` multipágina y limpieza de `PagesExportSection`
- **`src/engine/design/exportSettings.ts`:** añadido `pdfxPages?: 'active' | 'all'`.
- **`src/components/designer/ExportPanel.tsx`:** muestra contexto de página activa en el resumen multipágina (`Page 2 · W × H px`), expone el selector `PDF pages` (`Active page` / `All pages (N)`) cuando `format === 'pdfx4'` en documentos multipágina, y actualiza el resumen/aviso a `N pages · native sizes` / `All N pages · native sizes · single PDF/X-4`.
- **`src/components/designer/PagesExportSection.tsx` y `src/styles/designer-export.css`:** retirados estilos inline a `.pages-export-section` (con `rem` y tokens del tema) y ocultada la sección en documentos de 1 página sin objetos seleccionados para no duplicar controles de exportación.

## 3. Pruebas y verificación
- **Tests nuevos:**
  - `tests/color-pdfx4.test.ts`: verificación real con **Poppler `pdfinfo -box`** y **Ghostscript `inkcov`** sobre Página 2 desplazada (`300×500` px → `225×375` pt, K-only sin fuga de cian de Página 1), PDF/X-4 multipágina (`Pages: 2` con `TrimBox` distintos) y comando `designer.export.pdfx4` con `all_pages: true`.
  - `tests/design-export-panel.test.ts`: ocultación de `PagesExportSection` en 1 página sin selección, aparición sin estilos inline en multipágina, resumen `Page 2 · 300 × 500 px` y selector `PDF pages` en PDF/X-4.
  - `tests/designer-multipage-hostile.test.ts` (test 15): `exportPlan` en Página 2 respetando overrides `background: null` (transparente) y `#112233`.
- **Verificación visual (`dev:sandbox`, `127.0.0.1:5183`, `1440×900`, servidor detenido tras la prueba):**
  - 1 página sin selección: `ExportPanel` limpio sin sección `Pages & Objects Export`.
  - Creación y activación de Página 2 + herramienta `Text` (`"Page 2"`): contorno limpio, texto operativo sin bloqueos.
  - `ExportPanel` en Página 2: resumen `Page 2 · 1080 × 1080 px`, `Pages & Objects Export (2 pages)`, cambio a `PDF/X-4` → `PDF pages` → `All pages (2)` mostrando `All 2 pages · native sizes · single PDF/X-4` y `2 pages · native sizes`; **0 errores de consola / `pageerror`**.
