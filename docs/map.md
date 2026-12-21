# Mapa del código

Generado por `node scripts/map.mjs --write` desde [map-contracts.mjs](../scripts/map-contracts.mjs) e imports. `npm test` comprueba vigencia y anclas; no editar a mano.

## Antes de cambiar código

1. Busca archivo, **contratos** y **módulos centrales**.
2. Cada cambio: `npm run test:related`.
3. Actualiza juntos los lados del contrato; registra nuevos en `scripts/map-contracts.mjs`.
4. Al cerrar: `npm test`.
5. Para rendimiento, sigue el [protocolo](depuracion.md#protocolo); registra sondas en «Qué se mide hoy». `tests/trace-domains.test.ts` lo comprueba.

## Contratos que el compilador no ve

Las tablas de contratos [1](map-contracts.md), [2](map-contracts-2.md) y [3](map-contracts-3.md) incluyen todos sus archivos, anclas y tests. Se generan y comprueban junto a este índice.

## Módulos centrales

Los más importados por el resto del código: un cambio aquí se propaga lejos. Casi todo pasa por el store, así que «tests que lo alcanzan» por imports no discrimina (la mayoría del motor alcanza casi todos los tests); la columna útil es **tests directos**, los que lo importan y lo prueban por su nombre.

| Módulo | Importado por (src) | Tests directos |
| --- | --- | --- |
| [types.ts](../src/engine/types.ts) | 598 | 489 |
| [store.ts](../src/store/store.ts) | 428 | 533 |
| [icons.tsx](../src/components/ui/icons.tsx) | 226 | 1 |
| [primitives.tsx](../src/components/ui/primitives.tsx) | 167 | 1 |
| [actions.ts](../src/engine/design/actions.ts) | 118 | 130 |
| [doc.ts](../src/engine/design/doc.ts) | 102 | 176 |
| [Popover.tsx](../src/components/ui/Popover.tsx) | 101 | 10 |
| [id.ts](../src/lib/id.ts) | 83 | 0 |
| [objectSelection.ts](../src/engine/design/objectSelection.ts) | 80 | 48 |
| [media.ts](../src/lib/media.ts) | 71 | 101 |
| [raster.ts](../src/engine/design/raster.ts) | 67 | 52 |
| [InlineControls.tsx](../src/components/designer/InlineControls.tsx) | 63 | 3 |
| [ops.ts](../src/engine/ops.ts) | 60 | 24 |
| [catalog.ts](../src/engine/catalog.ts) | 58 | 34 |
| [pages.ts](../src/engine/design/pages.ts) | 54 | 23 |
| [index.ts](../src/engine/params/index.ts) | 52 | 21 |
| [libraryTypes.ts](../src/engine/libraryTypes.ts) | 51 | 15 |
| [actions.ts](../src/engine/actions.ts) | 46 | 44 |
| [render.ts](../src/engine/design/render.ts) | 46 | 23 |
| [format.ts](../src/lib/format.ts) | 43 | 1 |

## Por área

| Área | Archivos | Tests que la importan directamente |
| --- | --- | --- |
| `src` | 2 | 0 |
| `src/components/assets` | 18 | 14 |
| `src/components/chat` | 23 | 29 |
| `src/components/composer` | 20 | 25 |
| `src/components/designer` | 190 | 116 |
| `src/components/gallery` | 16 | 17 |
| `src/components/node` | 34 | 48 |
| `src/components/omni` | 6 | 6 |
| `src/components/projects` | 9 | 1 |
| `src/components/shell` | 45 | 45 |
| `src/components/space` | 10 | 11 |
| `src/components/studio` | 9 | 9 |
| `src/components/ui` | 29 | 38 |
| `src/engine` | 116 | 583 |
| `src/engine/agent` | 67 | 191 |
| `src/engine/color` | 24 | 26 |
| `src/engine/commands` | 7 | 77 |
| `src/engine/design` | 234 | 373 |
| `src/engine/flow` | 23 | 123 |
| `src/engine/fx` | 8 | 15 |
| `src/engine/gpu` | 6 | 1 |
| `src/engine/guides` | 1 | 1 |
| `src/engine/money` | 4 | 12 |
| `src/engine/nodecore` | 23 | 59 |
| `src/engine/nodes` | 8 | 38 |
| `src/engine/params` | 9 | 21 |
| `src/engine/planSteps` | 19 | 4 |
| `src/engine/providers` | 15 | 102 |
| `src/engine/skills` | 8 | 17 |
| `src/lib` | 49 | 599 |
| `src/store` | 22 | 538 |

340 de 1054 módulos no tienen ningún test que los importe directamente.

## Sin ningún test que los alcance

- [App.tsx](../src/App.tsx)
- [ExportFormatOptions.tsx](../src/components/designer/ExportFormatOptions.tsx)
- [ExportOptions.tsx](../src/components/designer/ExportOptions.tsx)
- [PagesExportSection.tsx](../src/components/designer/PagesExportSection.tsx)
- [CreateSpace.tsx](../src/components/space/CreateSpace.tsx)
- [ToolsSpace.tsx](../src/components/space/ToolsSpace.tsx)
- [color.commands.ts](../src/engine/design/color.commands.ts)
- [compositor.commands.ts](../src/engine/design/compositor.commands.ts)
- [designerGlobalColors.commands.ts](../src/engine/design/designerGlobalColors.commands.ts)
- [designerGrids.commands.ts](../src/engine/design/designerGrids.commands.ts)
- [designerGuides.commands.ts](../src/engine/design/designerGuides.commands.ts)
- [designerMarks.commands.ts](../src/engine/design/designerMarks.commands.ts)
- [designerPages.commands.ts](../src/engine/design/designerPages.commands.ts)
- [designerPagesExport.commands.ts](../src/engine/design/designerPagesExport.commands.ts)
- [designerPalettes.commands.ts](../src/engine/design/designerPalettes.commands.ts)
- [designerRecolor.commands.ts](../src/engine/design/designerRecolor.commands.ts)
- [designerShapeOps.commands.ts](../src/engine/design/designerShapeOps.commands.ts)
- [designerTemplates.commands.ts](../src/engine/design/designerTemplates.commands.ts)
- [designerTools.commands.ts](../src/engine/design/designerTools.commands.ts)
- [develop.commands.ts](../src/engine/design/develop.commands.ts)
- [developUpload.ts](../src/engine/design/developUpload.ts)
- [exportArtifact.commands.ts](../src/engine/design/exportArtifact.commands.ts)
- [exportArtifacts.ts](../src/engine/design/exportArtifacts.ts)
- [objectMenu.commands.ts](../src/engine/design/objectMenu.commands.ts)
- [objectOps.commands.ts](../src/engine/design/objectOps.commands.ts)
- [paint.commands.ts](../src/engine/design/paint.commands.ts)
- [pdfx4.commands.ts](../src/engine/design/pdfx4.commands.ts)
- [proof.commands.ts](../src/engine/design/proof.commands.ts)
- [generation.ts](../src/engine/nodecore/generation.ts)
- [asset.node.ts](../src/engine/nodecore/types/asset.node.ts)
- [audio.node.ts](../src/engine/nodecore/types/audio.node.ts)
- [image.node.ts](../src/engine/nodecore/types/image.node.ts)
- [model3d.node.ts](../src/engine/nodecore/types/model3d.node.ts)
- [ref.node.ts](../src/engine/nodecore/types/ref.node.ts)
- [text.node.ts](../src/engine/nodecore/types/text.node.ts)
- [tool.node.ts](../src/engine/nodecore/types/tool.node.ts)
- [video.node.ts](../src/engine/nodecore/types/video.node.ts)
- [commands.ts](../src/engine/nodes/commands.ts)
- [canvasPng.worker.ts](../src/lib/canvasPng.worker.ts)
- [designerBench.ts](../src/lib/designerBench.ts)
- [designerBenchProfessionalRun.ts](../src/lib/designerBenchProfessionalRun.ts)
- [save.worker.ts](../src/lib/save.worker.ts)
- [main.tsx](../src/main.tsx)
