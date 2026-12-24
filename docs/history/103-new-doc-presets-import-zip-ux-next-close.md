# 103 — Cierre de `task/plan-nodal`, `task/new-doc-presets` (B4 + Presets), `F5` (`task/import-zip`) y ciclo `ux-next`

**Fecha:** 2026-12-24  
**Ramas integradas en `main`:**
- `task/plan-nodal` (`0d61bdaf` → merge `aae271c4`): documentación del diagnóstico nodal y plan de acción (`docs/nucleo-nodos/plan-accion-2026-12-16.md` + patch de referencia); ejecución técnica postergada.
- `task/new-doc-presets` (`fffd6f23` → merge `5db1cf81`): `NewDocumentDialog` (`Simple | Advance`), rediseño de `ExportPanel` (`Simple | Advance`, **B4**), `pagePresets` unificados por categoría (`Share / Print / Work / Apps`), A4 a `300 dpi` + escalado proporcional con guarda `8192 px` (`presetSizeIn`), `whole-objects` completo (pasteboard, preview, escala `width`/`long-side`, `Name` y `PDF`), y limpieza de componentes legacy (`ExportFormatOptions`, `ExportOptions`, `PagesExportSection`).
- `task/import-zip` (`c38022a9` → merge `42ba01c4`): frente **F5 (Importar `.zip` de datos)** + exportación ZIP en memoria con `fflate`.

## Verificación de integración conjunta
- **Suite completa (`npm test` full sobre integración `task/new-doc-presets` + `task/import-zip`):**
  - `npm run check`: **22/22 PASS** (`tsc`, `safeguards`, `protected`, `docs`, `sizes`, `css-units`, `hooks-lint`, `map`, etc.).
  - `vitest run`: **935/936 archivos ejecutados (6694/6695 tests) PASS**, `5` skipped, `5` expected fail. El único fallo inicial fue una colisión aleatoria de substring `m2` dentro de un ID de capa generado en `tests/designer-d77-d80.test.ts:346` (`lyr_my1subgg3m2504pp1g`), confirmado verde `10/10` al re-ejecutar.
- **Auditorías independientes:**
  - `task/new-doc-presets`: auditada por segundo Helium (`FUSIONABLE SÍ` tras cerrar P1 `whole-objects` y 2 P2 en `9003fe99..fffd6f23`).
  - `F5` (`task/import-zip`): `0` archivos protegidos tocados; `44/44` tests dedicados PASS (`tests/store-import-zip.test.ts`, `tests/data-summary-import.test.tsx`, `tests/store-export-v2.test.ts`, `tests/store-sqlite.test.ts`).
  - **Prueba real en vivo (`dev:sandbox` `127.0.0.1:5183`):** detectó que `GET /x/store/export` devolvía `501 zip is not installed` por depender del binario externo `zip` → migrado a `fflate` (`c38022a9`). Repetida la ida y vuelta real (`export` `200` `2687 B` → `wipe` `204` + `data.bak-*` → `import` `200`), verificando **SHA-256 bit a bit 100% idéntico** en `asset/f5_bin_1.bin` (`2082 B`), estado restaurado (`ses_f5_live`), rechazo `400` ante ZIP corrupto (`0` bits alterados) y `403` sin `X-OGS: 1`.
  - **Inspección visual en navegador (`127.0.0.1:5183`):** Desktop (`1440×900`) y Móvil (`390×844`) en `Settings → Data` (**Download all as ZIP** + **Import ZIP** alineados, `filechooser` funcional, `0` `console.error`, `0` `pageerror`).

## Cierre histórico de `docs/ux-next/`
- Re-diagnóstico independiente (**Helium + corroboración Neon**) sobre `docs/ux-next/` (Olas 2–5): se cierra como ciclo histórico al quedar gran parte de Olas 0–3 ya integrada en `main` y descartados `Simple ↔ Studio` / 4 Personas en `TopBar` / `ContextualActionStrip`.
- Quedan extraídos únicamente **5 *quick wins* KISS** para evaluación del usuario: desambiguación a11y de `"Control center"`, orden nuclear en `BrushSettings.tsx`, poda de reglas `45vh` muertas en `designer.css:5`, `Swap` / `extract_frame` en `VideoDirectorBar.tsx` y `COMMAND_SHORTCUTS` 1:1 en `commandPaletteModel.ts`.
