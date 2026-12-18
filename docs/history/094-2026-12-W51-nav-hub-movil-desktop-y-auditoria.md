# 094 · Navegación unificada Studio | Create | Library, composer cápsula, bottom sheets y auditoría (2026-12-17/18)

Evidencia de la sesión en `task/nav-hub` (no estado actual de `main`; pendiente de `npm test` completo y merge). Base: `main` `ca0ffdbc`. Último commit de código: `aca15305` (56 commits, 58 archivos, +4.807 / −691). Cero cambios en motor ni esquema persistido.

## 1. Qué se construyó y qué se ganó

| Área | Commits clave | Resumen |
|---|---|---|
| Prototipado comparativo | — | Tres propuestas HTML y tres worktrees paralelos (`task/nav-dual`, `task/nav-triad`, `task/nav-hub`); elegida `nav-hub` híbrida con pestañas móviles `Chat \| Board`. |
| 3 pilares unificados | `55c8ec56` | **`Studio \| Create \| Library`** en `MobileHubBar` (móvil `<= 767px`) y rail lateral desktop (`Home` en `.side-footer`), navegación directa a pantalla completa sin *flyouts* ni drawers. |
| Hub `Studio` compartido | `16cffe78` | Fuente única en [studioHub.ts](../../src/lib/studioHub.ts) con `Recents \| Projects (Soon) \| Browse` (`Favorites` sobre `session.pinned`, `Archived`, `Hidden`, `Recent files`), botón `Manage`, sin barra `.pc-list-head` y flecha `←` de vuelta. |
| `Library` y `Sessions` | — | Chrome común estilo iOS (`BrowserChrome.tsx`, `LibraryCollections.tsx`, `LibraryTile.tsx`, `Gallery \| Collections` + `🔍`). |
| `Create \| Tools` | — | Selector en una fila móvil con sheets portaleados para `Generations` y `Library` (`PanelCompact`), y `Create \| Tools` en `SpaceHead` desktop. |
| Composer unificado | `74c38eee`, `f6387239`, `0dfc73e1`, `6559b6a8`, `1d27d65d`, `cf11f986` | 1 línea expandible (móvil y desktop): modos media con chip descartable `[Image ×]` + cápsula Flow (`MediaCapsule.tsx`); modo `Agent` con 3 píldoras traslúcidas (`Auto ▾`, `Options ▾`, `Models ▾` + icono `i`); menú `+` en acordeón de 1 columna (`Attach`, `Library`, `Create`, `Agent`, `Spaces`). |
| Bottom sheets nativos | `f6387239`, `921b809c` | Conversión automática en `Popover.tsx` para popovers `>= 240px` en `<= 767px`, con *scrim*, *handle*, pila anidada y métricas unificadas (`2.5rem`, `--fs-m`, `1rem`). |
| Sidebar desktop | `dd27957d`, `79190c7a`, `e2b7aea1`, `a2e464c5` | Rail traslúcido (`color-mix` + `blur(1rem)`) con iconos más nítidos, `Pin`/`PinOff`, +15% ancho expandido (`15rem`) y acoplado al layout en `>= 768px` sin `is-tablet-overlay`. |
| Tokens fuente de verdad | — | `--shell-*` y `--m-*` (móvil `<= 767px`) en `src/styles/tokens.css`. |

## 2. Auditoría externa, corroboración adversarial y cierres (`aca15305`)

- **Auditoría ciega solo lectura:** `auditor-neon` (Gemini 4 Neon · Medium) sobre el rango `ca0ffdbc..a2e464c5`.
- **Corroboración reproducible:** `verifier-hydrogen` (Gemini 4 Hydrogen · Medium) confirmó **B1, B2, B4 (`styleTab`), B5, B6, B7, B8a, B9 (parcial) y B10**; descartó **B8b** (`NOT A BUG`, `useLayoutEffect` síncrono); clasificó **B3** (`375px` Export sheet) y el selector de **B4** como cambios de contrato.
- **Cierre (`aca15305`):** todos los bugs confirmados reparados, contratos de test actualizados (`tests/topbar-minimal.test.ts`, `tests/visual-styles.test.tsx`) y cobertura añadida en `tests/nav-hub-regressions.test.tsx`.

## 3. Verificación y límites de evidencia

- **`node scripts/check-all.mjs`:** **22/22 PASS** (con `docs/map.md` actualizado).
- **Vitest dirigido (7 archivos tras `aca15305`):** **53/53 tests PASS** (`nav-hub-regressions`, `topbar-minimal`, `visual-styles`, `nav-hub-desktop`, `nav-hub`, `composer-control-center`, `home-nav`).
- **`npm run test:related` previo (`55c8ec56`):** 90/92 archivos (656 PASS; los 2 fallos de contrato `topbar-minimal.test.ts` y `visual-styles.test.tsx` quedaron resueltos en `aca15305`).
- **Pendiente antes de cerrar:** `npm test` completo, prueba visual final rápida del último lote en `npm run dev:sandbox`, merge a `main` en `ogs-merge/` (sin `push` sin confirmación), limpieza de los 3 worktrees (`ogs-nav-dual`, `ogs-nav-triad`, `ogs-nav-hub`) y actualización de `GEMINI.md`.
- **Deuda ligera conocida (no bloqueante):** `Composer.tsx` en `29.284 B` (a `716 B` del tope `30 KB`); CSS huérfano `.sidebar.is-tablet-overlay*` y `.nav-flyout*` (a limpiar en una pasada futura); `Projects` y `Editors` siguen pendientes de diseño/implementación.
