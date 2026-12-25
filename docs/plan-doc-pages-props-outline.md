# Diagnóstico y plan de ataque — Propiedades de documentos/páginas, Outline y controles contextuales del lienzo

**Fecha:** 2026-12-25  
**Base verificada:** `main` (`16dbfa5c`)  
**Estado:** Implementado y verificado en Hito 109 ([docs/history/109-doc-pages-props-outline.md](history/109-doc-pages-props-outline.md)).

## 1. Diagnóstico (estado real verificado en código)

1. **Renombrar el diseño (`doc.name`):**
   - **Full Designer:** sí existe en `src/components/designer/DocumentMenu.tsx:355` vía `renameDoc(sessionId, doc.id, name)`.
   - **Designer embebido:** carencia local. `src/components/studio/EmbeddedFileMenu.tsx` muestra `.studio-designer-name` como texto estático y no expone `Rename` en el menú `File` ni edición inline al pulsar/doble-clic sobre el nombre.

2. **Renombrar páginas (`page.name`):**
   - Sí existe en el motor (`renamePageAction`) y en UI (`PagesModule.tsx:152`, `PagesStrip.tsx:31`, `DocPageActions.tsx:179`), pero en el embebido falta el acceso contextual directo sobre el lienzo y su affordance en móvil es discreta.

3. **Controles contextuales del lienzo bloqueados en el embebido (`Stage.tsx:276-293`):**
   - `DocPageActions` (`L276`: barra contextual sobre cada página — nombre, renombrar, duplicar, fondo, tamaño, borrar) está oculta por `!props.board`.
   - `PageEditOverlay` (`L277`: edición directa de páginas en el lienzo) está oculto por `!props.board`.
   - `StageContextMenu` (`L284`: menú contextual de clic derecho sobre objetos y capas) está oculto por `!props.board`.

4. **Propiedades semánticas de documento y páginas vinculadas al `Outline` (carencia general):**
   - `src/components/designer/OutlinePanel.tsx` (`extractDocumentOutline` en `src/engine/design/richText.ts`) solo indexa capas de texto con estilo `H1–H6` y las exporta como marcadores PDF.
   - `PageSpec` solo guarda `{ id, name, x, y, width, height, background }`: no existen roles semánticos de página (`cover`, `toc`, `section`, `body`, `appendix`, `back-cover`), numeración / exclusión de índice ni propiedades estructurales del documento (`title`, `subtitle`, `author`, `subject`, `language`) vinculadas al `Outline` y a la exportación PDF.

---

## 2. Plan de ataque (nueva sesión, en worktree `task/doc-pages-props-outline`)

### Bloque A — Renombrado y controles contextuales en el lienzo embebido (KISS, reutilizando lo existente)
1. **Edición de `doc.name` en embebido:** reutilizar `renameDoc` en `EmbeddedFileMenu.tsx` (acción `Rename…` en menú `File` + clic/doble-clic inline en `.studio-designer-name`, accesible en desktop y móvil).
2. **Controles contextuales en `Stage.tsx`:** habilitar `DocPageActions` (versión compacta si `props.board`), `PageEditOverlay` y `StageContextMenu` en el board embebido sin duplicar componentes, verificando que no colisionen con la barra inferior `.studio-palette` ni con los menús móviles.

### Bloque B — Modelo mínimo de propiedades de documento y páginas + vínculo con `Outline`
1. **Tipos y motor (`src/engine/types.ts`, `src/engine/design/pages.ts`, `src/engine/design/docActions.ts`):**
   - Extender `PageSpec` con campos opcionales retrocompatibles: `role?: 'cover' | 'toc' | 'section' | 'body' | 'appendix' | 'back-cover'`, `excludeFromOutline?: boolean`, `excludeFromNumbering?: boolean`.
   - Extender `DesignDoc` con `meta?: { subtitle?: string; author?: string; subject?: string; language?: string }`.
   - Registrar comandos del agente correspondientes (`designer.doc.set_meta`, `designer.page.set_props` o ampliar `designer.page.rename` / `designer.page.set`) para mantener paridad 100 % con el registro de comandos.
2. **Integración con `Outline` y PDF (`src/engine/design/richText.ts`, `OutlinePanel.tsx`, export PDF):**
   - Unificar `extractDocumentOutline(doc)` para estructurar el árbol por **páginas con nombre/rol** + sus **encabezados `H1–H6`**, respetando `excludeFromOutline`.
   - Propagar `doc.name` / `doc.meta` y los nodos de página/encabezado a los metadatos y marcadores (bookmarks) del export PDF.

### Bloque C — UI mínima y cierre
1. Exponer las propiedades de página en `PagesModule.tsx` y `DocPageActions.tsx` (selector compacto de rol + toggles opcionales) y las propiedades del documento en `DocumentMenu.tsx` / `EmbeddedFileMenu.tsx`.
2. Verificación completa: auditoría Neon (KISS/DRY), QA Helium desktop + móvil, `npm run map`, `npm run check` (22/22) y `npm test` verde.
