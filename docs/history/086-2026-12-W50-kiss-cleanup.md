# 086 · Auditoría y Limpieza KISS v0.5.0: Olas 1–4, Tests Adversariales y Auditoría Ciega Neon (2026-12-10)

Rama: `task/kiss-v05` (sobre `v0.5.0` `2e50b5d6`). Commits: `952b5350`, `5afad004`, `09c4a25e`, `17745a28`, `9c781467`, `92053d6c`, `c1bece65`.

## Origen y metodología

- Seis agentes **Hydrogen** en paralelo auditaron el repositorio por dominio (`chat`, `nodes`, `designer`, `omnicanvas`, `shell-library`, `store-server`).
- Un **Neon independiente** contrastó los 6 reportes contra `src/` y `tests/`, descartando 7 trampas/falsos positivos (`SpatialGrid` `< 50 ms` en `adversarial-hydrogen-p10e.test.ts`, `shell.css` en `size-baseline.json`, `designer-connected-2.css`/`.palette-quick` en `ui-single-slider.test.ts`, `recCount` usado en `store-b-helpers.js`, `store-v2/` activo pre-P3, fast-path `ensureSchema` en `App.tsx`) y trazando 4 olas secuenciales.
- Tras ejecutar Olas 1–4, 2 **Hydrogen (Medium)** en modo adversarial añadieron 29 tests nuevos (`adversarial-kiss-core.test.ts`, `adversarial-kiss-ui.test.ts`), y un **Neon independiente sin contexto** revisó el diff completo (`2e50b5d6..c1bece65`) dando **Aprobar para merge**.

## Qué se hizo

1. **Ola 1 (`952b5350`) — Código muerto, CSS y salida de `context.ts` del baseline `> 30 KB`:**
   - Extraído `SYSTEM_PROMPT` a `src/engine/agent/systemPrompt.ts` (`context.ts` bajó de `43.8 KB` a `14.8 KB`, eliminado de `scripts/size-baseline.json`).
   - Podado CSS muerto/contradictorio en `node.css`, `studio.css` (`tile-sheen`), `space.css`, `designer.css` y `designer-connected.css`.
   - Eliminados métodos sin callers en `server/sqlite/store-b.js` (`readPartial`/`readPage`/`recRecent`/`recPage`, conservando `recCount`), props muertos `history`/`view`/`viewBar` en `ToolPalette.tsx`, `legacyById`, micro-wrappers (`OmniWorkspace`, `WorkspaceMenu`, `connectedState`, `external-cli-uploads`, `saveReport`) y exports internos sin consumidor.
   - Delegado `distributeDeltas` en `distributeBoxes` (`src/engine/design/transform.ts`, sin mutar el array recibido).

2. **Ola 2 (`5afad004`) — Despresurización de archivos al 95–99% de `30 KB` y `shell.css`:**
   - Partido `src/styles/shell.css` (`41.2 KB` → `21.6 KB` + `shell-panels.css` `19.6 KB`, eliminado de `scripts/size-baseline.json` — solo queda `nanogpt.ts`) y absorbidos `shell-tail.css`, `sidebar-peek.css` y `topbar-home.css`.
   - Splits cohesivos `< 24 KB`: `raster.ts` → `rasterLive.ts`, `design/actions.ts` → `docActions.ts`, `NodeWorkspace.tsx` → `useBoxSelect.ts` + `useCanvasShortcuts.ts`, `flow/actions.ts` → `flow/run.ts`, `jobs.ts` → `jobHelpers.ts`.

3. **Ola 3 (`09c4a25e`) — Fronteras de dominio y desfragmentación:**
   - Extraída toda la UI de Designer fuera de `NodeSide.tsx` (`22.5 KB` → `10.5 KB`, 0 imports a `components/designer/`) hacia `DesignerSideFrame.tsx` y `designer-side.css`.
   - Eliminados 16 micro-archivos consolidando `library*.ts` (`libraryHelpers.ts`, `libraryTokens.ts`), `engine/agent/` (`agentUtils.ts`), `composer/` (`ComposerChrome.tsx`) y `flow/` (`flowUtils.ts`).
   - Deduplicados `PortDots`, `AssetTile`, `AlignPanelSection` (conservando `alignPrefs` en `ToolModule`), `useDesignerSelectionSummary` y `useModifierKeys` (`Space` + `isEditableTarget` con `contentEditable` anidado).

4. **Ola 4 (`17745a28`) — Server, Store, Actions y validación delta unificada:**
   - `server/local-store.js` (`27.7 KB` → `19.4 KB`): extraídos `media-join.js` (`/join` + `ffmpeg`) y `store-admin.js` (`/info`, `/export`, `/wipe`), conservando intactos los 3 motores pre-P3 (`state.json`, `store-v2/`, `ogs.sqlite`).
   - Unificada validación de commits delta en `server/commit-validate.js` (compartida por `store-v2.js` y `store-sqlite.js`, con `JSON.parse` en `delta.up`, `delta.small` y `delta.spend.append`).
   - `src/store/store.ts` (`26.4 KB` → `20.6 KB` vía `persistDriver.ts`), `src/engine/actions.ts` (`28.4 KB` → `13.8 KB` vía `directActions.ts`) y deduplicación de alertas en `src/engine/credit.ts`.

5. **QA adversarial y cierre ciego Neon (`9c781467`, `92053d6c`, `c1bece65`):**
   - Añadidos `tests/adversarial-kiss-core.test.ts` (**17/17 PASS**) y `tests/adversarial-kiss-ui.test.ts` (**12/12 PASS**).
   - Cerrados bugs reales detectados: paridad `400` en JSON corrupto (`delta.up`, `delta.small`, `delta.spend.append`), crash `TypeError` en SQLite con `delta.spend` malformado, import residual en `NodeSide.tsx`, `contentEditable` anidado en `isEditableTarget`, persistencia de `alignPrefs` en `ToolModule` y limpieza de `engine-import-cycles-baseline.json`.

## Verificación

- `node scripts/check-all.mjs`: **22/22 PASS** (`tsc`, `sizes`, `docs`, `dead-exports`, `engine-structure`, `css-units`, `map` 123 contratos).
- `npx vitest run`: **823/823** suites existentes PASS (**5,851 PASS**) + **29/29** tests adversariales nuevos PASS (`adversarial-kiss-core` + `adversarial-kiss-ui`).
- **Auditor Neon independiente sin contexto:** **Aprobar para merge** (0 bloqueantes, 0 importantes pendientes).
