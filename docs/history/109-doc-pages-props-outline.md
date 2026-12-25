# 109 — Propiedades semánticas de documento/páginas, Outline jerárquico y controles contextuales en embebido

**Fecha:** 2026-12-25  
**Rama:** `task/doc-pages-props-outline` (sobre `8b2621d9`)  
**Plan:** [plan-doc-pages-props-outline.md](../plan-doc-pages-props-outline.md)

## Resumen de cambios

1. **Designer embebido en Studio (Bloque A):**
   - Renombrado de documento en [EmbeddedFileMenu.tsx](../../src/components/studio/EmbeddedFileMenu.tsx): botón editable inline en la barra superior + acción `Rename…` en el menú `File`.
   - Controles contextuales habilitados en [Stage.tsx](../../src/components/designer/Stage.tsx): `DocPageActions` (modo compacto sin colisión con `.studio-palette`), `PageEditOverlay` y `StageContextMenu` (sin atajos de inspector en modo `board`).
   - [ContextMenuShell.tsx](../../src/components/designer/ContextMenuShell.tsx): portaleado a `document.body` (`createPortal`) para que `position: fixed` mantenga coordenadas exactas de viewport dentro del tablero embebido de Studio.

2. **Propiedades semánticas, Outline, PDF y comandos del agente (Bloque B):**
   - Tipos retrocompatibles en [docType.ts](../../src/engine/design/docType.ts): `Page.role` (`cover | toc | section | body | appendix | back-cover`), `Page.excludeFromOutline`, `Page.excludeFromNumbering` y `DesignDoc.meta` (`subtitle`, `author`, `subject`, `language`).
   - Motor y saneamiento: `pageNumbersOf` y normalización estricta en `sanitizePages` ([pages.ts](../../src/engine/design/pages.ts)), `setPagePropsAction` ([pageOps.ts](../../src/engine/design/pageOps.ts)), `setDocMeta` con historial undo/redo ([docActions.ts](../../src/engine/design/docActions.ts)).
   - Paridad de comandos: `designer.doc.set_meta` ([commands.ts](../../src/engine/design/commands.ts)) y `designer.page.set_props` + props opcionales en `designer.page.add` ([designerPages.commands.ts](../../src/engine/design/designerPages.commands.ts)).
   - Outline y PDF: `extractDocumentOutlineTree` ([richText.ts](../../src/engine/design/richText.ts)), árbol por páginas/roles/numeración + `H1–H6` y cabecera de metadatos en [OutlinePanel.tsx](../../src/components/designer/OutlinePanel.tsx), marcadores PDF jerárquicos `/Outlines` ([pdfInteractive.ts](../../src/engine/color/pdfInteractive.ts)) y metadatos `/Info`, `/Lang` y XMP con escape XML completo y validación BCP 47 ([pdfx4.ts](../../src/engine/color/pdfx4.ts), [pdfx4Objects.ts](../../src/engine/color/pdfx4Objects.ts)).

3. **UI compartida DRY (Bloque C):**
   - [PagePropsForm.tsx](../../src/components/designer/PagePropsForm.tsx) reutilizado en `DocPageActions` y `PagesModule` (con aislamiento de eventos en `Popover`).
   - [DocMetaForm.tsx](../../src/components/designer/DocMetaForm.tsx) reutilizado en `DocumentMenu` y `EmbeddedFileMenu`.

## Verificación

- **Auditoría KISS/DRY/arquitectura/seguridad (Neon):** 4 bugs reales detectados y corregidos (escape XML + validación BCP 47 en XMP, burbujeo de eventos en `Popover` de `PagesModule`, normalización de props semánticas en `sanitizePages`, atajos de inspector en `StageContextMenu` en modo `board`), cubiertos por [doc-pages-props-outline.test.tsx](../../tests/doc-pages-props-outline.test.tsx).
- **QA visual en `dev:sandbox` (`127.0.0.1:5183`):** PASS en desktop (`1280×800`) y móvil (`390×844`), 0 errores de consola; el portal de `ContextMenuShell` se verificó en segunda pasada.
- **Checks y suite:** `npm run check` `22/22` PASS; `vitest` `949/949` archivos activos PASS (`6 805` tests PASS, `5` expected fail preexistentes en `main`, `5` skipped).
