# 104 — Micro-ola UX Quick Wins (`task/ux-quick-wins`, QW1–QW5 + polish visual)

**Fecha:** 2026-12-24  
**Rama:** `task/ux-quick-wins` (`5f743c65..0db05681` → merge `769e7e0b` en `main`)  
**Verificación:**
- **Auditoría externa Neon (commit por commit):** `FUSIONABLE SÍ` (`0` bloqueantes P0/P1 tras cerrar P1 en `86bed47b`, `0` zona protegida, todos `<= 30 KB`, CSS 100% en `rem`).
- **Batería adversarial Helium externo (`0db05681`):** `tests/adversarial-ux-quick-wins.test.tsx` (**17/17 PASS**); atrapó y cerró un bug real de doble clic síncrono en `extractLastFrame` (`fce75374`, guarda `extractingRef`).
- **Capturas visuales ANTES vs. DESPUÉS en `dev:sandbox` (`127.0.0.1:5183`):** Desktop (`1440×900`) y Móvil (`390×844`) verificados (`0` `console.error`, `0` `pageerror`).
- **`npm test` full:** `npm run check` **22/22 PASS**, **939/939 suites ejecutadas PASS** (`6721` passed, `5` expected fail, `5` skipped, `0` fallos).

## Cambios cerrados
1. **QW1 (`5f743c65`) — Desambiguación a11y `"Control center"`:** `TopBarHub.tsx` → `"Studio menu"` (y `"Back to Studio menu"`); `ComposerOptions.tsx` → `"Prompt options"`; 4 suites de tests actualizadas.
2. **QW2 (`1fbfa3e4`) — Orden nuclear en `BrushSettings.tsx`:** `Size → Opacity → Color (+ Texture)` unificado en `compact`, `card`, default y `erase` + `tests/brush-settings-order.test.ts`.
3. **QW3 (`e640772a`) — Higiene CSS móvil en `src/styles/designer.css:5`:** podadas las declaraciones `45vh` / `min-height: 260px` sobrescritas por `responsive-touch.css` / `designer-connected.css`, preservando reglas `<= 540px`.
4. **QW4 (`ae2f063f`, `86bed47b`, `4612253d`, `fce75374`) — `VideoDirectorBar.tsx` + `media-quick.css`:**
   - Botón `Swap ⇄` centrado entre `First frame` y `Last frame` cuando ambos aplican.
   - Botón `Extract last frame ($0)` sobre `extract_frame` local con guardas `mountedRef`, `extractingRef`, re-lectura fresca de `useStore.getState()` post-`await` y `catch` con `toast`.
   - Slots `First frame` / `Last frame` cuadrados con etiqueta arriba y `Camera move` plegable por defecto (`ChevronDown` + `aria-expanded` + badge activo).
5. **QW5 (`e63fdb75`, `4612253d`) — `CommandPalette` (`Ctrl+K`):**
   - `COMMAND_SHORTCUTS` poblado 1:1 con 11 comandos verificados contra el registro real (`allCommands()`/`offered()`), preservando `fieldsOf()`.
   - Iconos semánticos propios en `CommandPalette.tsx` (`Undo2`, `Redo2`, `Copy`, `ClipboardCopy`, `Group`, `Ungroup`, `Layers`).
