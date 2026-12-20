# 100 — Projects, Documentos, Browse file manager y recuperación de conflictos (2026-12-20)

Rama: `task/projects` (base `032a4d44`).

## Qué se implementó

### 1. Projects (carpetas integradas en Studio)
- **Modelo (`src/store/projects.ts`):** carpetas planas de 1 nivel con propiedad exclusiva (`projectId` en sesiones, assets, entradas de Library y documentos). Borrar un proyecto nunca borra su contenido (limpia `projectId`). Incluye `name`, `description` opcional, color por defecto + 8 presets + color personalizado, icono opcional o ninguno, `computeProjectSummaries` (con filtro `isListed`) y `queryProjectItems` como fuente única de verdad compartida entre `ProjectDetailView` y `SessionsBrowse`.
- **Integración en Studio (`src/lib/studioHub.ts`, `src/components/shell/SessionsPanel.tsx`, `navModel.ts`):** `Projects` vive dentro de la cápsula `[ Recents | Projects | Browse ]` de Studio (desktop y móvil), accesible también desde `SidebarProjects`, `HomeView`, `ProjectBadge` y `Send to…` / `Move to project` en Library, Sessions, Lightbox y barra de selección masiva.
- **Unificación visual KISS (`src/components/projects/*`):**
  - `ProjectEditorModal` reutiliza `InlineColor` de OGS (`Sliders | Picker | Palettes`, bottom-sheet en móvil), `Field`, `useDialogFocus` (con soporte `Tab` en popovers) y guard de `Escape`.
  - `ProjectDetailView` + `AddProjectItemsPopover` (extraído por SRP) reutilizan `.browser-seg`, `Segmented`, `LayoutSegmented`, `BrowserSelectBar`, `CardMenu` y tokens semánticos.

### 2. Documentos (`.md`, `.txt`, `.docx`, `.pdf`, `.svg`)
- **Ingesta y almacenamiento (`src/store/documents.ts`, `src/engine/documentFiles.ts`, `server/local-store.js`):** carga bajo demanda de `mammoth` y `pdfjs-dist` (`loadPdfJs` compartido), extracto de 8 KB en estado ligero + archivo completo en `blobDb` (`docfile:<id>`), soporte MIME en disco y descarga vía `downloadBlob`.
- **Chat, Agente y Designer (`src/engine/design/importDocument.ts`, `attachments.ts`, `Composer.tsx`, `FeedList.tsx`, `HomeBar.tsx`, `DesignerSideFrame.tsx`):** adjuntar documentos con delimitación `<attached_document>`, creación y edición de notas `.md`/`.txt` en `DocumentPreviewModal`, y apertura directa en Designer como `Pages` nativas (`.pdf` por página ráster, `.md`/`.txt`/`.docx` paginado A4 con texto enriquecido, `.svg` vía importador SVG).

### 3. Browse como file manager contextual de Studio
- **`src/components/shell/SessionsBrowse.tsx` + `BrowseChrome.tsx`:** navegación por niveles internos (`Folders / Projects / <Proyecto>`, `Favorites`, `Archived`, `Hidden`) sin salir de `Browse`, barra de ruta con `←` para subir de nivel, menú `+` contextual (oculto en carpetas virtuales), popover de filtros contextual (`Layout`, `Sort`, `Grid size`), filtro `Type ▾` junto a `Manage` y selección masiva de archivos en sitio.
- **Cohesión adicional:** barra lateral translúcida desktop ajustada a `64%` de opacidad (`studio-hub-desktop.css`) y popover de filtros de `Recents` unificado en `.segmented`.

### 4. Desbloqueo de conflictos de guardado (`Use this tab`)
- **`src/lib/disk.ts`, `src/lib/idb.ts`, `src/store/saveRecovery.ts`, `src/components/shell/SaveGuardBanner.tsx`:** acción **Use this tab → Overwrite & continue** que lee el disco de forma estricta (`fetchStateStrict`), guarda copia de seguridad `:overwritten-disk-*` en IndexedDB (abortando si falla), fuerza el envío del commit (`bypassDiscarding`) y hace rollback completo con `disk.snapshot()` / `disk.restore()` si cualquier paso falla.

## Auditorías y verificación
- Auditorías independientes ejecutadas y cerradas: Opus (parcial), Neon Persistencia, Helium Atacante, Helium A Ciegas, GPT externa, Neon Final, Helium KISS/Estilos, Helium Final Bugs/Adversarial, y Neon SRP/DRY.
- Inspección visual en vivo en Desktop (`1280×800`) y Móvil (`390×844`) sobre `dev:sandbox`.
- `npm run typecheck`: PASS · `node scripts/check-all.mjs`: **22/22 PASS** · `vitest run`: **915/915 archivos PASS** (5 skipped) · **6,497 tests PASS** · **0 fallos**.
