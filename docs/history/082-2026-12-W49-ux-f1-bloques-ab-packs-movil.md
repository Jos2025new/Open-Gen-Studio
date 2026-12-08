# 082 · UX-F1: Bloques A y B, Packs 1–4, regresiones GPT/D23 y maquetación móvil (2026-12-07)

Base `main` (`932db11a`) → rama `task/ux-f1` (`cee1decf`) + delta posterior sin commit ni merge. Continuación directa de [081](081-2026-12-W49-ux-f1.md) y [09-estado-decisiones-y-proxima-sesion.md](../ux-next/09-estado-decisiones-y-proxima-sesion.md).

## 1. Bloques A y B cerrados (`cee1decf`)

- **Bloque A (`A1–A4`):**
  - `A1`: `Fit width` / `ZoomPill` y cálculo de cámara según `panelSide` y tablet (`fitView.ts`, `ZoomPill.tsx`), manteniendo intactos los márgenes de escritorio y el aislamiento de `EmbeddedDesigner`.
  - `A2`: `measureTrimBox` bajo demanda + confirmación inline (`Trim` / `Cancel`, [ADR 0002](../decisions/0002-confirmaciones-de-la-app.md)) y toast informativo en `Trim to content` (`canvasSize.ts`, `CanvasSize.tsx`).
  - `A3`: sustitución de `<Crop />` por `<Frame />` en `Page & background` (`DocumentMenu.tsx`, `CanvasSize.tsx`).
  - `A4`: anclaje espacial de `Export…` según `detail.source` (`document` → `.topbar-doc-btn`, `hub`/atajo → `.topbar-more-btn`) en `DesignerWorkspace.tsx`.
- **Bloque B (`B1–B3`; `B4` diferido):**
  - `Document ▾` incorpora `Import` y depura su estructura.
  - `[☰•]` (`TopBarHub.tsx`) agrupa acciones en `Status` / `This session` sin mezclar controles exclusivos de Designer.
  - Menú `Workspace & layout` limpio en `PanelRail.tsx`.
  - `Guides & rulers` distribuido en 3 puntos coherentes: botón de TopBar `Guides & rulers`, `NavigatorModule` y `Transform & Page`.
  - `B4` (`ExportPanel`) permanece diferido hasta recibir la maqueta/diseño del usuario.

## 2. Auditorías KISS (Sonnet) y escalabilidad (Neon) → Packs 1–4 (delta sobre `cee1decf`)

Cambios consolidados en el árbol de trabajo (sin commit):

- **Fuente única y selectores estrechos:** estado `fitMode` unificado en `ZoomPill.tsx`, helper puro `guideCount(doc)` en `src/engine/design/guides.ts`, y selector reactivo `useStageViewSelector` en `src/components/designer/stageViewBus.ts`.
- **Rendimiento y limpieza de `NavigatorModule` y `Popover`:** `NavigatorModule.tsx` con dependencias estrechas, throttle real de `100 ms` durante `paintingLive()`, limpieza al desmontar y retirada de 2 chips redundantes; memoización de `usePopover()` en `Popover.tsx`.
- **Suscripciones y bus tipado:** listeners y suscripciones acotadas en `TopBar.tsx`, `TopBarHub.tsx` (con `useShallow`) y `DesignerWorkspace.tsx`; nuevo `src/components/designer/inspectorBus.ts` (TTL `2000 ms`, sustituyendo `setTimeout(0)` y 4 eventos `ogs:*` huérfanos).
- **Móvil, identidad visual y tests:** fallback móvil `'tool'`/`'color'` → `'props'` en `LayersPanel.tsx`; acento neutro `--active-bg`/`--active-fg` ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)) en `.topbar-guides-btn` (`topbar-groups.css`); separación de `tests/right-panel-modular.test.ts` → `tests/designer-guides-zoom.test.ts`.

## 3. Rondas adversariales y segundas opiniones

- **Ronda limpia `adv-clean` (`tests/adversarial-packs-1-4.test.ts`):** detectó y reparó 3 fallos: re-composición diferida en `NavigatorModule`, montaje frío bajo `<StrictMode>` en `AiOpsModule` y toast vivo tras mutación intermedia en `CanvasSize`.
- **Auditoría independiente de GPT 6.2 Sol (`medium`):** confirmó y reparó 3 regresiones junto con auditoría de hermanos entre Chat, Nodes y Designer (`NodeCanvasParts.tsx` y `ChatWorkspace.tsx` ya cubrían `feed`/`nodes`/`assets`/`generations`):
  1. `DesignerChatImport` (`memo`) aislado en `DesignerWorkspace.tsx`, suscrito a `feed`, `graph.nodes`, `assets` y `generations`.
  2. `designerClipboard.ts` (`Ctrl+X` asíncrono) capturando `targetDocId`, `targetLayerId`, `targetRev`, `selAtCopy` e `inStoreAtCopy` —este último restaurado tras detectar la regresión `D23` en `tests/designer-audit-d23-d28.test.ts:44` durante el `npm test` global, protegiendo también `EmbeddedDesigner.tsx`.
  3. `trimRasterKey(doc)` en `canvasSize.ts` + `subscribeRaster`/`rasterVersion` en `CanvasSize.tsx`.
  - Tests permanentes añadidos en `tests/adversarial-gpt-regressions.test.ts` (`6/6`).
- **Revisión independiente de Neon (`medium`)** *(Opus bloqueado por cuota semanal de terceros `429`)*: veredicto **`APROBADO`** (`0` bloqueantes; sin roce con [ADR 0031](../decisions/0031-nucleo-de-nodos.md)). Quedan 4 observaciones menores no bloqueantes registradas para no sobreingeniar: validar `activeSessionId` también en `cut`, slot único `pending` / scroll doble en `inspectorBus` + `TransformModule`, suscripción incondicional a `rasterVersion` en `CanvasSize` y re-blit en `composite` de `NavigatorModule`.

## 4. Maquetación móvil `375×812`

Ejecutada por el equipo (`2× Hydrogen low` + `1× Neon low`):

- `src/components/ui/ImportFromChat.tsx`: estructura semántica con `.node-from-chat-msg`, `.node-from-chat-actions` y `.node-from-chat-close`.
- `src/styles/responsive-touch.css` (`10 495 B`): mantiene escritorio en 1 fila intacta; en `<= 768px` distribuye la píldora en 2 filas dentro de `calc(100% - 1rem)`, oculta por CSS `.tool-help` y `.stage-hint.subtle` para evitar atajos de escritorio encimados, y desplaza `.stage-hint` de error a `top: 6.25rem` cuando el banner está presente.
- `src/components/designer/PanelExtraModules.tsx`: foco suave con `scrollIntoView({ block: 'start', behavior: 'smooth' })`.

## 5. Evidencia real observada

- **Corrida global `npm test` (previa al ajuste `D23` y al ajuste móvil):**
  - `check-all.mjs`: **22/22 PASS**.
  - Vitest (`404.27 s`): **817/825 archivos PASS**, **5** skipped, **3** failed (`5 837` passed, `5` xfail, `5` skipped, `3` failed):
    - `D23` (`tests/designer-audit-d23-d28.test.ts:44`): corregido después y re-verificado en **33/33 PASS** junto a `adversarial-gpt-regressions` y `adversarial-packs-1-4`.
    - 2 carreras preexistentes `.tmp.*` en `tests/external-cli-uploads.test.ts:93` y `tests/external-cli-artifacts.test.ts:183` (en aislado: **2/2 suites, 8/8 tests PASS**).
- **Verificación tras la última edición (`responsive-touch.css`):**
  - `npm run map`: `123` contratos.
  - `npm run typecheck`: `0` errores.
  - `npm run check` (`check-all.mjs`): **22/22 PASS**.
  - Vitest: **8/8 suites / 77/77 tests PASS** (`adversarial-gpt-regressions` `6/6`, `adversarial-packs-1-4` `14/14`, `f1-mobile-tablet` `12/12`, `f1-designer-contextual`, `node-notices-canvas` `5/5`, `ux-f1-mobile-regression`, `designer-guides-zoom`, `shape-boolean`).
- **Verificación visual (`dev:sandbox`, `127.0.0.1:5183`; servidor detenido `PORT_5183_FREE`):**
  - Comprobado en `1440×900` y `375×812` con `0` `pageerror` y `overflowX: false`.

## 6. Pendientes al cierre

- `git commit` del delta sobre `cee1decf` en `task/ux-f1` (sin merge ni push a `main` hasta orden del usuario) + corrida opcional de `npm test` global post-ajustes.
- **Bloque B4 (`ExportPanel`):** esperando maqueta/diseño del usuario.
- **Ola 0 en `main`:** `HTTP 400 /x/store/v2/commit` (`Save error` / `Disk copy pending`) y carreras `.tmp.*` en `tests/external-cli-uploads.test.ts:93` y `tests/external-cli-artifacts.test.ts:183`.
- **Diferido / opcional:** micro-pack KISS (`designerOverlay`, `inspectDevelopLayer`), 4 notas menores de Neon y Olas 2–5 ([docs/ux-next/10-cierre-sesion-2026-12-07.md](../ux-next/10-cierre-sesion-2026-12-07.md)).
