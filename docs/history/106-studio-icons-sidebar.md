# 106 — Studio (`Recents` + `Browse`), Poda de `Sparkles`, Iconografía propia y `SidebarNav` configurable (`task/studio-icons-sidebar`)

**Fecha:** 2026-12-24  
**Rama:** `task/studio-icons-sidebar`

## Cambios integrados
1. **Studio `Recents` + `Browse` (`c8c944d0` + ajustes Neon):**
   - `SessionRow.tsx` + `SessionsPanel.tsx` + `SessionsLayout.css`: ocultos los checkboxes de fila (`CardCheck`) y de grupo (`GroupCheck`) fuera del modo `Manage → Select`; eliminados los 3 iconos sueltos de fila (`Hide`, `Archive`, `Pin`) en vista `list` dejando un único menú `⋮` (`Pin`/`Archive`/`Hide`/`Rename`/`Delete`) y el indicador pasivo `.pc-pin-badge`; eliminadas las 5 columnas huérfanas (`— — — 4 —`) y su CSS muerto, mostrando resumen legible (`Agent · 1 gen`, `4 designs`, `empty`) + fecha relativa.
   - `SessionsLayout.css`: alineación vertical exacta (`centerY`) entre la flecha `←` y el breadcrumb `Folders / Favorites` en el `pathBar` de `Browse`.
2. **Poda de `Sparkles` + Iconografía propia (`5c9e9088` + ajustes Neon):**
   - Nuevo icono propio **`DesignerIcon`** (`src/components/ui/designer-icon.tsx`, 24×24 SVG: regla en D semicircular + lápiz diagonal) consistente en los 3 sets (`lucide`, `phosphor`, `obra`).
   - `navModel.ts`: `Canvas` renombrado a **`Nodes`** con icono `Network`, `Omnicanvas` con `GitBranch`, `Designer` con `DesignerIcon`, `Create` con `SquarePlus`.
   - Poda completa de los 31 usos clichés de `Sparkles` en la UI (conservado únicamente en `ProjectIcons.tsx` y `elementPacks.ts`), reemplazados por iconos semánticos (`FileImage`, `Link2`, `Check`, `SwatchBook`, `Scissors`, `SlidersHorizontal`, `BookOpen`, `Cpu`, `Wrench`, `Images`, `MessageSquare`).
3. **Barra lateral izquierda configurable (`631d14ab` + ajustes Neon):**
   - `src/components/shell/sidebarLayout.ts`: layout persistente en `localStorage` (`ogs:sidebar-layout-v1`) con normalización segura ante datos corruptos, protección de ítems esenciales (`studio`), reordenamiento puro y reset.
   - `src/components/shell/SidebarNav.tsx` + `sidebar-nav.css`: drag & drop con MIME propio (`application/x-ogs-sidebar-item`) + guardia self-hover, y popover **`Customize sidebar`** con toggles de visibilidad, botones de reordenamiento por teclado/táctil (`Move up` / `Move down`) y `Reset default`.

## Verificación
- **Adversarial Helium (`tests/adversarial-studio-icons-sidebar.test.tsx`):** `10/10` PASS (incluye guarda estática anti-regresión de `Sparkles`, 3 sets de `DesignerIcon`, `localStorage` corrupto, DnD y `SessionRow`/`SessionsBrowse`).
- **Auditoría externa Neon (DRY/KISS/arquitectura):** `FUSIONABLE CON AJUSTES` (`0` P0, `3` P1 + P2s aplicados).
- **Verificación visual en `dev:sandbox` (`127.0.0.1:5183`, Desktop `1440×900` y Móvil `390×844`, `0` `console.error`/`pageerror`):** `Recents` limpio + `Manage → Select`, `Browse` `←` alineado al píxel (`centerY=134`), `SidebarNav` con `DesignerIcon` / `Nodes` / `Customize sidebar`, y móvil `390×844` sin desbordes ni `Sparkles`.
