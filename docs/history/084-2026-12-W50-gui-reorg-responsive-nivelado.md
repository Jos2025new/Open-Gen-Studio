# 084 · Reorganización GUI, Mobile-First → Tablet → Desktop, nivelado Fotor + Figma, `--accent-ui` y auditorías KISS/SOLID/YAGNI/QA (2026-12-09)

Rama: `task/gui-reorg` (sobre `main` `c1c36529`). Commits principales: `98402ec7`, `12feff35`, `8ea52e08`, `0e6fb254`, `ce7504c2`, `5fc07085`, `4b9016c6`, `37222de3`, `2ef9eb43`, `41f71827`.

## Qué se resolvió

1. **Panel izquierdo general y categoría virtual `Designs`:**
   - Reorganización alineada a la izquierda en `Sidebar.tsx`, `SidebarNav.tsx`, `SidebarSessions.tsx` y `navModel.ts`: `Home`, `Explore` (`Create` + `Tools` en *flyout* en tablet/escritorio y desplegable en línea en móvil), accesos directos `Designs` y `Brand Library` con estado `is-active` (`activeLibraryCategory`), sección plegable `Spaces` (`Studio`, `Canvas`, `Designer`, `Omnicanvas`), lista en línea de `Sessions` con búsqueda (`🔍`) y opciones (`···`: orden reciente/antiguo/A–Z, fijadas y `All sessions`), y pie compacto (`Library`, `Spending`, `Provider pool`, `Settings`).
   - Categoría virtual `Designs` en `Library` (`src/components/gallery/DesignsAssets.tsx`) agregando los documentos de diseño de sesiones visibles (excluyendo vistas internas de Studio vía `isDesignDoc`).
   - Se conservaron íntegras todas las propiedades del panel izquierdo: plegado hacia arriba con *peek* flotante (`is-folded`/`is-peek`), alternancia estrecho (`48px`) ↔ ancho (`208px`), *overlay* efímero en tablet y *drawer* en móvil.

2. **Inspector derecho de Designer (6 esenciales + `+`) y menú contextual de lienzo:**
   - 6 módulos esenciales por defecto (`Navigator`, `Layers`, `Adjust` [revelado tonal estilo Fotor/Darktable, separado de `Properties`], `Fx` [filas planas con interruptor rápido + `>` *drill-down*], `AI Tools` [rejilla visual 2 columnas] y `Uploads` [*dropzone* + inserción 1-clic]) + botón discreto `+` para activar/quitar subpaneles opcionales (`Properties`, `Tool`, `Color` con `#HEX` editable y cancelación con `Escape`, `Transform & Page`).
   - Rail derecho etiquetado (`3.5rem` con icono + mini-etiqueta) y menú contextual por clic derecho en lienzo (`StageContextMenu.tsx`: duplicar, borrar, mostrar/ocultar, bloquear/desbloquear, orden de capas con giro automático a la izquierda cerca del borde derecho y acciones raster).

3. **Arquitectura responsive Mobile-First (`375px`) → Tablet (`768–1099px`) → Desktop (`>= 1100px`):**
   - Fuente única de *breakpoints* y bus de exclusión mutua de *overlays* en `src/lib/breakpoints.ts` (`MOBILE_MAX = 767`, `TABLET_MAX = 1099`, `notifyOverlayOpen` / `onOtherOverlayOpen`).
   - Contención exacta a `375px` (`base.css` `overflow-x: clip`, eliminación del `-100vw` en `prompt-box.css`, *drawer* móvil 100% opaco con `Provider pool` inline y `.side-panel` a `100vw`, dock inferior compacto y coordinación con `MobileBottomSheet`).
   - En tablet (`820×1180`), `> 85%` de lienzo libre con *overlays* mutuamente exclusivos sin pisar preferencias de escritorio (`ogs:sidebar-wide` / `ogs:layers-collapsed`) y `ThumbQuickRail` coordinado (`Right-handed` / `Left-handed`).

4. **Nivelado visual *theme-agnostic* (Fotor + Figma) y fuente de verdad `--accent-ui`:**
   - Sin romper ninguna de las 5 bases (`atlas`, `grafito`, `claro`, `blanco`, `original`) ni los modos `soft` y `high` contrast: *sidebar edge-to-edge* en escritorio, `InlineSlider` con barra inferior limpia de `3px`, corrección de 3 bugs previos de tematización (scrollbar `#2a2a2f`, 4 `--hover-bg` inexistentes y `stageTheme.ts` leyendo `document.body`).
   - Token derivado `--accent-ui: color-mix(in srgb, var(--accent) 62%, var(--surface-3))` (`82%` en bases claras, `var(--accent)` en Alto Contraste) que atenúa deslizadores, interruptores, *ticks* del rail y barras de progreso en sincronía automática con los 6 presets de acento en *Settings*, reservando `--accent` pleno para el logo y CTAs principales.

## Auditorías y estabilización

- **Revisión UX (perfiles Canva móvil/tablet e Illustrator tablet/desktop)** + plan *mobile-first* validado por Neon externo.
- **Auditoría KISS (`4b9016c6`):** 9 bugs P1 reparados (desfase `flex: 0 0 3.5rem` del rail, `#HEX` `Escape`, giro de submenú, `ProviderPool` móvil, especificidad `.side-btn`, `LayersPanel` móvil/tablet, `FxModule` bloqueado, `All sessions` cierre de *overlay*) + poda de CSS/código muerto.
- **Auditoría SOLID sin contexto (`37222de3`):** persistencia del layout movida al dominio (`panelModules.ts`), registro exhaustivo de módulos/iconos, deduplicación de `LayersPanel`, unificación de `requestInspectorFocus`, `Designs`/`Brand Library` como `Entry[]`, `isDesignDoc` (`doc.ts`), `isListed` (`assetFilter.ts`) y bus compartido de *overlays*.
- **Auditoría YAGNI sin contexto (`2ef9eb43`):** consolidación de overrides CSS entre `studio-polish.css` y `right-panel-modular.css`, migración completa de los 5 consumidores de `isListed`, eliminación de re-exports y parámetros sin uso.
- **QA adversarial en vivo con Hydrogen (`41f71827`):** 6 hallazgos detectados y reparados + re-verificados **6/6 PASS** (cero errores de consola) en Desktop `1440×900`, Tablet `820×1180` y Móvil `375×812`.

## Verificación

- `node scripts/check-all.mjs`: **22/22 PASS** (incluidos `tsc`, `sizes`, `css-units`, `dead-exports`, `map`).
- `npm test` completo (`826` archivos): **820/826 PASS** (`5844+` tests PASS), con las 9 suites de aserciones desfasadas por la reorganización actualizadas y pasando en verde; único fallo preexistente sin relación en `tests/theme-tokens.test.ts` (`--r-s: '0.375rem'` vs `'6px'` de la migración previa a `rem` en `main`).
