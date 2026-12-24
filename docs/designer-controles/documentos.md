---
type: inventario
title: Documentos, importar y exportar
description: Nuevo documento, selector de documentos, importar, exportar, guardar en galería, deshacer, portapapeles y arrastrar y soltar.
tags: [designer, documentos, import, export]
updated: 2026-10-28
related: [barra-superior, tamanos, capas, atajos, estudio-embebido]
---
# Documentos, importar y exportar

Las acciones de archivo del Designer están repartidas entre la barra superior (`DesignerWorkspace.tsx:84`), el selector de documentos, atajos de teclado y gestos sobre el lienzo. Los presets de documento salen de `DOC_PRESETS` y los de exportación de [exportSettings.ts](../../src/engine/design/exportSettings.ts). El Studio embebido repite el menú de archivo en uno solo ([[estudio-embebido]]).

| Control | Dónde está hoy | Qué estado modifica | Cuándo aparece | Notas | Dónde quedaría en la propuesta | Estado | Mockup |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pantalla vacía «Start a design» (6 presets) | Espacio de trabajo (`DesignerWorkspace.tsx:153`) | Crea documento (`newBlankDoc`) | Sesión sin documentos | Mismos presets que el menú New document | Igual que hoy | se conserva | no dibujado |
| New document › Square 1:1 (1080×1080) | Menú New document (`doc.ts:36`) | `newBlankDoc` | Menú abierto | Los 6 presets son filas de un único menú | Igual que hoy | se conserva | no dibujado |
| New document › Portrait 4:5 (1080×1350) | Menú New document (`doc.ts:37`) | `newBlankDoc` | Menú abierto | — | Igual que hoy | se conserva | no dibujado |
| New document › Story 9:16 (1080×1920) | Menú New document (`doc.ts:38`) | `newBlankDoc` | Menú abierto | — | Igual que hoy | se conserva | no dibujado |
| New document › Landscape 16:9 (1920×1080) | Menú New document (`doc.ts:39`) | `newBlankDoc` | Menú abierto | — | Igual que hoy | se conserva | no dibujado |
| New document › Poster 2:3 (1200×1800) | Menú New document (`doc.ts:40`) | `newBlankDoc` | Menú abierto | — | Igual que hoy | se conserva | no dibujado |
| New document › A4 portrait (2480×3508, 300 dpi) | Botón + New document (`doc.ts:43`) | `newBlankDoc` guarda `dpi: 300` | Documento nuevo | En un documento ya abierto, A4 sigue la resolución de ese documento (150 dpi si no tiene) | Igual que hoy | se conserva | no dibujado |
| Choose canvas (botón + miniaturas) | Encima del lienzo (`DocumentPicker.tsx:42`) | Preferencia `ogs:canvas-picker-open`; despliega la lista | Hay documento | Muestra el nombre del documento activo | Igual que hoy | se conserva | no dibujado |
| Canvases (lista de miniaturas) | Panel desplegable (`DocumentPicker.tsx:31`) | `selectDoc` | Selector abierto | Cada fila: miniatura, nombre y tamaño | Igual que hoy | se conserva | no dibujado |
| Import image (botón) | Barra superior (`DesignerWorkspace.tsx:95`) | `importDesignFiles` | Hay documento | Acepta PNG, JPEG, WebP, GIF, SVG, HEIC/HEIF y EPS (`designerFile.ts:17`); varios archivos a la vez | Igual que hoy | se conserva | no dibujado |
| Import from chat (botón + popover) | Barra superior izquierda (`ImportFromChat.tsx:64`) | `chatToDesigner` como capas de un diseño o un diseño por imagen | Imágenes del chat sin usar | Opciones «As layers of one» y «Each as a design» (`DesignerWorkspace.tsx:124`) | Igual que hoy | se conserva | no dibujado |
| Save to Library | Barra superior (`DesignerWorkspace.tsx:114`) | `Image` guarda un PNG tras confirmar; `Editable` abre el formulario de Library | Hay documento | Abre `Editable` si ya hay enlace | Igual que hoy | se conserva | no dibujado |
| Export (botón + panel) | Barra superior ([DesignerWorkspace.tsx](../../src/components/designer/DesignerWorkspace.tsx)) | Abre el panel y recupera la última exportación, también con Ctrl/Cmd+Shift+E | Hay documento | PNG, JPG, WebP, SVG y PDF | Panel compartido | implementado | sandbox pendiente |
| Export › What is it for? | [ExportPanel.tsx](../../src/components/designer/ExportPanel.tsx) | Aplica un preset de serie o propio | Panel abierto | Logo / brand prepara un ZIP con SVG, PNG y PNG @2x | Ajuste superior | implementado | sandbox pendiente |
| Export › Format, What to export, Size, Name | [ExportPanel.tsx](../../src/components/designer/ExportPanel.tsx) | Cambia formato, área, escala y nombre de archivo | Panel abierto | Lienzo, selección de píxeles o una capa visible. La miniatura es un PNG de hasta 512 px por lado | Ajuste rápido | implementado | sandbox pendiente |
| Export › More options | [ExportAdvanceBlocks.tsx](../../src/components/designer/ExportAdvanceBlocks.tsx) | Ajusta fondo, compresión, papel y orientación del PDF o guarda un preset propio | Panel abierto | Los presets de serie se conservan | Plegado | implementado | sandbox pendiente |
| Export › Export / Cancel | [ExportPanel.tsx](../../src/components/designer/ExportPanel.tsx) | Solicita la descarga o cancela la preparación | Panel abierto | Una capa o selección desaparecida bloquea Export. La app recuerda los ajustes tras solicitar la descarga | Al pie del panel | implementado | sandbox pendiente |
| Ctrl+S | Teclado (`designerKeys.ts:32`) | `saveNow` (estado y píxeles pendientes) | Siempre | No exporta; guarda el estado de la app | Igual que hoy | se conserva | no dibujado |
| Undo / Redo (botones) | Barra superior (`DesignerWorkspace.tsx:91`) | `undoDoc` / `redoDoc` | Hay documento | Atajos Ctrl+Z, Ctrl+Shift+Z, Ctrl+Y | Igual que hoy | se conserva | no dibujado |
| Copiar / cortar / pegar imagen (Ctrl+C, Ctrl+X, Ctrl+V) | Documento (`designerClipboard.ts:68`) | Con selección de píxeles copia solo esos píxeles (cortar los borra); pegar crea capa | Siempre en el Designer completo | Mensajes de error si el navegador no escribe imágenes en el portapapeles | Igual que hoy | se conserva | no dibujado |
| Arrastrar un activo de la galería al lienzo | Lienzo (`Stage.tsx:1294`) | `placeAsset` (capa nueva, o base si no hay capas) | Sobre el lienzo | Gesto sin botón | Igual que hoy | se conserva | no dibujado |
| Evento ogs:upload | Ventana (`DesignerWorkspace.tsx:78`) | Abre el selector de Import image | Designer completo | Lo disparan otras partes de la app | Igual que hoy | se conserva | no dibujado |

## Enlaces

- [[barra-superior]] · [barra-superior.md](barra-superior.md)
- [[tamanos]] · [tamanos.md](tamanos.md)
- [[capas]] · [capas.md](capas.md)
- [[atajos]] · [atajos.md](atajos.md)
- [[estudio-embebido]] · [estudio-embebido.md](estudio-embebido.md)
- [[README]] · [Índice](README.md)

## Exportación de fase 1

Designer y Studio abren el mismo panel. La preparación se comparte con `exportDocFile` y la herramienta local `export_design` del agente. La selección de píxeles conserva su máscara como imagen incrustada en SVG/PDF. En el lienzo o una capa, SVG mantiene sus objetos editables y PDF puede usar fuentes estándar. El PDF de imprenta con sangrado y marcas, y la conversión de texto a contornos quedan pendientes.

La miniatura se actualiza tras 500 ms sin cambios. El archivo se prepara al pulsar Export y el peso aparece después de solicitar la descarga. Para PDF de uso doméstico hay A4, Carta, Legal, A3 y A5 en vertical u horizontal. Los ajustes antiguos de A4 se leen como A4 vertical.

El navegador recibe el archivo ya preparado y un nombre sugerido. En la misma instancia de la app los nombres repetidos llevan sufijo numérico. Cancelar impide solicitar una descarga pendiente. Si la preparación de un archivo del lote de marca falla, el ZIP no se genera.

[Motor de exportación](../../src/engine/design/exportJob.ts) · [Pruebas del motor](../../tests/design-export-job.test.ts) · [Pruebas del panel en Studio](../../tests/studio-designer.test.ts). Prueba visual y descarga real en sandbox pendientes.
