# 094 · Navegación unificada Studio | Create | Library, composer cápsula, bottom sheets y auditoría (2026-12-17/18)

Evidencia de la sesión del 2026-12-17/18 (no estado actual). Base: `main` `ca0ffdbc`. Rama integrada: `task/nav-hub` (56 commits de código + 2 de cierre/docs, 58 archivos, +4.807 / −691). Cero cambios en motor ni esquema persistido.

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

- **`npm test` completo (`node scripts/check-all.mjs && vitest run` sobre `1a64ee7e`):** `check-all.mjs` **22/22 PASS**; Vitest **902/903** archivos activos PASS (**6.431/6.432** tests PASS, 5 skipped, 5 expected fail; 485,95 s). El único fallo fue `tests/theme-tokens.test.ts:157` (su parser regex no ignoraba `@media (max-width: 767px) { :root { ... } }` y leía `--fs-xs: 0.75rem` como desktop), corregido con `stripAtMedia()` y verificado **41/41 PASS** (**903/903** archivos activos en verde).
- **Límites de evidencia:** no se ejecutaron pruebas con proveedores de pago reales ni captura visual automatizada final tras `aca15305` (el usuario validó en vivo en `http://127.0.0.1:5183/`).
- **Deuda ligera conocida (no bloqueante):** `Composer.tsx` en `29.284 B` (a `716 B` del tope `30 KB`); CSS huérfano `.sidebar.is-tablet-overlay*` y `.nav-flyout*` (a limpiar en una pasada futura); `Projects` y `Editors` siguen pendientes de diseño/implementación.
