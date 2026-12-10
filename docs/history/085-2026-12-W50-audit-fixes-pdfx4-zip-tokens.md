# 085 · Auditoría Core + Visual: ZIP `store-v2`, PDF/X-4 (`path` + `fx`), tokens/temas, breakpoints `767px`, `MAX_SIDE` y sincronización documental (2026-12-09/10)

Rama: `task/audit-fixes` (sobre `main` `098cb24e`). Commits: `c3d6844f`, `6f768197`, `5b34b433`, `78be336d`, `d1d7af57`, `571ed118`.

## Origen y metodología

- Dos recorridos **Hydrogen** en paralelo (Core & Fuentes de Verdad + Visual, UI & Tokens) cazaron incongruencias entre docs/contratos/tests y el código real tras `081`–`084`.
- Un **Neon independiente sin contexto** auditó el plan contra el código real antes de tocar nada, destapando 6 puntos ciegos (segundo fallo oculto en `TODAY['--shadow-card']`, carrera de `v2.read()` y colisión de `/tmp` en `/x/store/export`, `normalizePath` ya existente en `svgImport/pathData.ts`, desalineación tripartita en `ExportOptions.tsx`, cascada de `--bar-shadow` en `claro`/`blanco`) y fijó criterios binarios **PASS/FAIL** anti-trampa.

## Qué se resolvió

1. **Export ZIP en formato 2 (`server/local-store.js`, `tests/store-export-v2.test.ts`):**
   - `GET /x/store/export` lee ahora `v2.readHead()` / `v2.read()` dentro de `serialState(...)` cuando no hay SQLite, genera rutas temporales únicas con `randomUUID()`, aplica `sanitizeKeysInText(raw, true)` + limpieza de `settings.keys` (modo `0o600`) y excluye `store-v2/`, `backups/` y `*.tmp` sin modificar el módulo protegido `server/store-v2.js`.
   - Test de caja negra descomprimiendo el `.zip` binario con `unzip` + prueba de concurrencia real (3 exports + 1 commit `v2` simultáneos).

2. **Tokens, Temas y Contrastes (`tokens.css`, `soft-contrast.css`, `high-contrast.css`, `studio-polish.css`):**
   - Restaurados `--r-s: 6px; --r-m: 16px; --r-l: 24px` y `--shadow-card` originales en `[data-base="original"]` (dejando `6px / 12px / 18px` en `:root` para las bases modernas y `px-to-rem` en 0), devolviendo `tests/theme-tokens.test.ts` a **41/41 PASS** sin rebajar ninguna aserción.
   - Movido `--bar-shadow: var(--shadow-float)` de `studio-polish.css` a `[data-base="claro"]` y `[data-base="blanco"]` en `tokens.css`, y acotado `--bar-shadow` en `soft-contrast.css` / `high-contrast.css` respetando `tests/settings-layout.test.ts`.
   - Eliminadas todas las referencias a tokens inexistentes (`--fs-sm`, `--text-1`, `--warning`, `--active-fg`, `--bg-2`, `--surface-1`) y `.trace-dot` migrado a `var(--danger)`.

3. **Responsive y Layout (`App.tsx`, `responsive-touch.css`, `studio.css`, `space.css`, `designer-connected-2.css`, `right-panel-modular.css`, `tablet-layout.css`, `studio-polish.css`):**
   - Unificados todos los breakpoints móviles a `MOBILE_MAX = 767` (`768px`/`760px`/`48rem` eliminados).
   - `ZoomPill` movido a `max-width: 767px` (podando CSS muerto de `540px` y `.nav-zoom-pct`/`.tool-btn`), `ThumbQuickRail` simétrico en tablet (`0.625rem`, reservando `4.25rem` solo si el panel está a la derecha), `.side-panel.is-expanded` a `calc(100vw - var(--sidebar-w))` en escritorio (`0 px` de brecha abierto y plegado) y hover de `.fx-quick-main` reparado respetando ADR 0024 M.

4. **PDF/X-4 completo (`src/engine/color/pdfx4Geometry.ts`, `pdfx4.ts`, `pdfx4Preflight.ts`, `tests/color-pdfx4-geometry.test.ts`):**
   - `shape.type === 'path'` serializado como vectores PDF reales (`m/l/c/h`) vía `normalizePath(s.d, multiply(shapeMatrix(s), tm))`, respetando `fillRule: 'evenodd'` (`f*` / `W* n`) y estilos de trazo (`J`, `j`, `d`).
   - Capas `fx` procesadas con `fxPlan(doc.layers)`: `scope: 'layer'` rasterizado con margen `fxRasterMargin` (sin cortar sombras/blurs) y `scope: 'below'` aplanando solo la pila inferior mientras preserva capas vectoriales y K-only superiores; `dpi` acotado por `MAX_EXPORT_PIXELS`, callback inyectable `rasterizeFx` (browser + Node) y reporte en `preflight.warnings`.

5. **Límite `MAX_SIDE = 8192` (`commands.ts`, `ExportOptions.tsx`, `designer-commands.test.ts`, `media-schema-parity.test.ts`):**
   - Fuente única `MAX_SIDE` / `MAX_EXPORT_SIDE` compartida entre motor, comandos Zod y controles raster de exportación, permitiendo abrir y recortar documentos legacy `> 8192 px`.

6. **Sincronización documental:**
   - Actualizados `README.md`, `docs/README.md`, `docs/features/persistencia.md`, `docs/external-cli-uploads.md` (LRU), `docs/guia-marca-y-tokens.md`, `docs/pendientes*.md` (`C0`, `C9`, `G8`, `task/ux-f1`), `docs/designer-guia-usuario.md`, notas de vigencia en `designer-tecnico*.md` y `designer-controles/README.md`, y `docs/map.md`.

## Verificación

- `node scripts/check-all.mjs`: **22/22 PASS** (`tsc`, `protected`, `docs`, `sizes`, `css-units`, `gui`, `commands`, `map`).
- `npm test`: **823/823** suites ejecutables en verde (`5882` tests + `5` skipped).
- **Caja negra real:** `unzip` binario en `store-export-v2.test.ts`; **Ghostscript (`png16m` + `tiffsep`)** + `sharp` en `color-pdfx4-geometry.test.ts` y `color-pdfx4.test.ts` (**6/6 PASS**); **Chromium real** sobre `dev:sandbox` (`127.0.0.1:5183`): `TOKEN_AUDIT` **15/15** (5 bases × 3 contrastes, 0 incidencias), `.side-panel.is-expanded` **0 px** de brecha en `1280px` (abierto y plegado) y **0 `overflowX` / 0 `pageerror`** en `375 / 767 / 768 / 1099 / 1280px`.
- **Revisor externo independiente (Neon sin contexto):** **6/6 PASS**, 0 defectos bloqueantes.
