# 102 — Cierre de auditoría integral (`task/audit-fixes`, Bloques 1–5 + P1 motor/UI + DRY)

**Fecha:** 2026-12-24  
**Rama:** `task/audit-fixes` (base `main` `1b743236`, 9 commits atómicos: `216d308c`..`38fb620c`)  
**Verificación:** `npm run check` **22/22 PASS**, auditoría externa cruzada + verificación visual Desktop (`1440×900`) y Móvil (`390×844`) en `dev:sandbox` (`0` `console.error`, `0` `pageerror`).

## Bloques cerrados
1. **Bloque 1 — Seguridad y Tauri (`216d308c`, `2549e565`):**
   - Endurecimiento de `server/media-relay.mjs` (validación de origen, sin redirecciones abiertas, `try/catch` en `new URL` devolviendo `400 bad url`, CSP `sandbox` en respuestas).
   - CSP en `src-tauri/tauri.conf.json` con `'wasm-unsafe-eval'` para `lcms-wasm` y `@resvg/resvg-wasm`, y arranque no bloqueante del sidecar en `src-tauri/src/main.rs`.
2. **Bloque 2 — Datos, perfiles y SaveGuard (`901a1df4`, `2549e565`):**
   - Escape de etiquetas `<attached_document>` y prioridad de extensión de archivo en `documentFiles.ts`.
   - Sanitización estricta en `chatProfileModel.ts` y `chatProfiles.ts` (incluidos `model` y `defaults` en creación/actualización sin `...patch` sin filtrar).
   - Endurecimiento de recuperación de conflictos en `idb.ts`, `saveRecovery.ts` y `SaveGuardBanner.tsx` (copia de seguridad obligatoria antes de sobrescribir disco y banner preservado si falla el servidor o falta writer lock).
3. **Bloque 3 — Rich Text, PDF/X-4 y Páginas (`852da278`, `2549e565`, `69aa13c4`, `38fb620c`):**
   - Escáner inline Markdown estrictamente `O(n)` en `richText.ts` (sin backtracking en delimitadores sin cerrar, preserva `2 * 3 * 4` y URLs con `*`, mapeo exacto de `existingRuns` en delimitadores y IDs `run_md_N` sin colisiones).
   - `extractDocumentOutline` salta líneas iniciales vacías; `TextEditor`/`TextQuickBar` sincronizan estado de edición vía `ogs:text-editor-state`.
   - `pdfInteractive.ts`: percent-encode seguro de `/URI` no-ASCII y `/Rect` proporcional por `run.href`; escape PDF/XMP y geometría rotada en `pdfx4*.ts`.
   - Guardas `Number.isFinite` en `pageOps.ts` (`addPage`, `reorderPage`, `movePage`, `resizePage`) y edge cases en `pagesExport.ts` / `pagesSvg.ts`.
4. **Bloque 4 — UI Designer, Móvil, Color y Accesibilidad (`03987097`, `2549e565`, `4b243386`, `38fb620c`):**
   - `MobileBottomSheet`: `pointercancel` restaura altura sin plegar, reabrir preserva `detent`, deep-link despliega incluso el mismo módulo plegado.
   - `ColorModule` / `ColorChannels` / `ColorSpacesPanel` / `ColorPlane`: `lastPickedRef` limpio al inicio del efecto, sincronización de `drafts`, layout fluido en `Lab` (`0 px` recorte) y rejilla `2×2` en `CMYK`.
   - `useDialogFocus`: stack real de modales y trampa `Tab` confinada al `.popover` activo; `SelectMenu`: devuelve foco al trigger y cierra con `Tab`.
   - `TextQuickBar`: poda runs vacíos en `toggleRunProp` y limpia `colorValue: undefined`; techo del dock ampliado a `54rem` (`0 px` recorte en `1440×900`).
   - `ThumbQuickRail`: limpia listeners de `window` si se oculta mid-drag y acota `offset`; `DesignerSideFrame`: `Escape` ignora IME / `.popover` / `<select>` y acota `createOffset`.
   - **DRY (`DEBT-2`):** extraído `PageSizeForm.tsx` (`MAX_SIDE = 8192`, conversión de unidades sin borrar valores escritos) compartido por `PageEditOverlay`, `DocPageActions` y `DocumentMenu`.
5. **Bloque 5 — Tira contextual unificada (`40b06d95`):**
   - Eliminado `ContextualActionStrip.tsx` (código muerto desde `7a44cca0`), CSS `.contextual-action-strip` y `MutationObserver` huérfano de `Popover.tsx`.
   - Corregida prioridad de selección en `ContextStrip.tsx` (formas vectoriales y multi-selección sobre capa `text` activa) y migradas 5 suites de tests + contratos.

## Suites añadidas / actualizadas
- `tests/media-relay-security.test.ts`, `tests/bloque2-data-safety.test.ts`, `tests/bloque3-richtext-pdf-pages.test.ts` (`15/15`), `tests/bloque4-designer-ui-mobile-color.test.tsx` (`6/6`), `tests/bloque4-ui-p1-fixes.test.tsx` (`7/7`), `tests/audit-polish-regressions.test.tsx` (`4/4`), `tests/save-conflict-recovery.test.ts` (`5/5`), y suites contextuales migradas (`f1-designer-contextual`, `adversarial-ux-f1-designer`, `adversarial-gpt-regressions`, `popover-and-dock-stacking`).
