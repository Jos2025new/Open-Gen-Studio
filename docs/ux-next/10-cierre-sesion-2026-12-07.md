# 10 · Cierre de sesión UX-F1: Bloques A/B1–B3, Packs 1–4 y móvil `375 px` (2026-12-07)

> **Propósito:** actualizar el estado desde [09-estado-decisiones-y-proxima-sesion.md](09-estado-decisiones-y-proxima-sesion.md) tras cerrar los Bloques A y B1–B3 (`cee1decf`), los Packs 1–4 de KISS/escalabilidad, las auditorías de GPT y Neon, y el ajuste móvil `375×812` en `task/ux-f1`. Evidencia completa y rutas de código en [082-2026-12-W49-ux-f1-bloques-ab-packs-movil.md](../history/082-2026-12-W49-ux-f1-bloques-ab-packs-movil.md).

---

## 1. Qué avanzó desde `09`

| Frente de `09` | Estado al cierre (2026-12-07) | Notas |
|---|---|---|
| **Bloque A (`A1–A4`)** | **Cerrado (`cee1decf`)** | `Fit width`/`ZoomPill` + cámara `panelSide`/tablet, `measureTrimBox` + confirmación inline en `Trim to content`, icono `<Frame />` en `Page & background`, anclaje de `Export…` por `detail.source`. |
| **Bloque B1–B3** | **Cerrado (`cee1decf`)** | `Document ▾` con `Import`, `[☰•]` agrupado en `Status`/`This session`, `Workspace & layout` limpio en `PanelRail`, y `Guides & rulers` distribuido en TopBar, `NavigatorModule` y `Transform & Page`. |
| **Bloque B4 (`ExportPanel`)** | **Abierto (diferido)** | Sin tocar a la espera de la maqueta/diseño del usuario. |
| **Packs 1–4 (KISS + escalabilidad)** | **Implementado (sin commit sobre `cee1decf`)** | `fitMode` único, `guideCount(doc)`, `useStageViewSelector`, `NavigatorModule` con throttle `100 ms` y limpieza, `usePopover` memoizado, suscripciones estrechas (`useShallow`), `inspectorBus.ts` (`TTL 2000 ms`), acento neutro ADR 0024 en `.topbar-guides-btn`, fallback móvil en `LayersPanel` y split `designer-guides-zoom.test.ts`. |
| **Maquetación móvil `375×812`** | **Implementado (sin commit sobre `cee1decf`)** | `ImportFromChat.tsx` + `responsive-touch.css` (`<= 768px` en 2 filas dentro de `calc(100% - 1rem)`, ocultación CSS de `.tool-help`/`.stage-hint.subtle`, `top: 6.25rem` en `.stage-hint` de error) + `scrollIntoView` en `PanelExtraModules.tsx`. |

---

## 2. Veredicto de auditorías independientes

- **Ronda `adv-clean` (`tests/adversarial-packs-1-4.test.ts`):** 3 fallos detectados y corregidos (`NavigatorModule` re-composición diferida, `AiOpsModule` cold-mount `<StrictMode>`, `CanvasSize` toast tras mutación intermedia).
- **GPT 6.2 Sol (`medium`):** 3 regresiones confirmadas y reparadas con cobertura permanente (`tests/adversarial-gpt-regressions.test.ts`, `6/6`): `DesignerChatImport` (`memo`) con suscripción a `feed`/`graph.nodes`/`assets`/`generations`, `designerClipboard.ts` `Ctrl+X` asíncrono con captura completa (`targetDocId`, `targetLayerId`, `targetRev`, `selAtCopy`, `inStoreAtCopy` restaurado tras detectar `D23`), y `trimRasterKey(doc)` + `subscribeRaster`/`rasterVersion` en `CanvasSize.tsx`.
- **Neon (`medium`)** *(Opus bloqueado por `429` semanal de terceros)*: **`APROBADO`** (`0` bloqueantes; compatible con [ADR 0031](../decisions/0031-nucleo-de-nodos.md)). 4 observaciones menores registradas sin sobreingeniería: `activeSessionId` en `cut`, slot único `pending`/scroll doble en `inspectorBus` + `TransformModule`, suscripción incondicional a `rasterVersion` en `CanvasSize` y re-blit en `composite` de `NavigatorModule`.

---

## 3. Estado de verificación en `task/ux-f1`

- Tras la última edición (`responsive-touch.css`): `npm run map` (`123` contratos), `npm run typecheck` (`0` errores), `npm run check` (`check-all.mjs` **22/22 PASS**), Vitest dirigido **8/8 suites / 77/77 tests PASS**, y `D23` + suites adversariales **33/33 PASS**.
- Visual en `dev:sandbox` (`127.0.0.1:5183`, servidor apagado `PORT_5183_FREE`): `1440×900` y `375×812`, `0` `pageerror`, `overflowX: false`.
- En el `npm test` global previo a `D23` y móvil (`817/825` PASS), los otros 2 fallos fueron carreras preexistentes `.tmp.*` en `tests/external-cli-uploads.test.ts:93` y `tests/external-cli-artifacts.test.ts:183` (**2/2 suites, 8/8 tests PASS** en aislado).

---

## 4. Pendientes y próximos pasos claros

1. **Cerrar el delta en `task/ux-f1`:** hacer `git commit` del delta sobre `cee1decf` (sin merge ni `git push` hasta confirmación explícita del usuario) y, si se requiere, correr `npm test` global post-ajustes.
2. **Bloque B4 (`ExportPanel`):** esperar maqueta/criterio del usuario antes de rediseñar o partir la exportación.
3. **Prioridad en `main` (Ola 0):** corregir `HTTP 400 /x/store/v2/commit` (`Save error` / `Disk copy pending`) y las carreras `.tmp.*` en `tests/external-cli-uploads.test.ts:93` y `tests/external-cli-artifacts.test.ts:183` (requiere autorización por protección de persistencia).
4. **Opcional / diferido:** micro-pack KISS (`designerOverlay`, `inspectDevelopLayer`), 4 notas menores de Neon y Olas 2–5 de [README.md](README.md).
