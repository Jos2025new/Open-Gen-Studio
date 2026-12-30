# Mapa del código

Generado por `node scripts/map.mjs --write` desde [map-contracts.mjs](../scripts/map-contracts.mjs) e imports. `npm test` comprueba vigencia y anclas; no editar a mano.

## Antes de cambiar código

1. Busca archivo, **contratos** y **módulos centrales**.
2. Cada cambio: `npm run test:related`.
3. Actualiza juntos los lados del contrato; registra nuevos en `scripts/map-contracts.mjs`.
4. Al cerrar: `npm test`.
5. Para rendimiento, sigue el [protocolo](depuracion.md#protocolo); registra sondas en «Qué se mide hoy». `tests/trace-domains.test.ts` lo comprueba.

## Contratos que el compilador no ve

Las tablas de contratos [1](map-contracts.md), [2](map-contracts-2.md), [3](map-contracts-3.md) y [4](map-contracts-4.md) incluyen todos sus archivos, anclas y tests. Se generan y comprueban junto a este índice.

## Módulos centrales

Los más importados por el resto del código: un cambio aquí se propaga lejos. Casi todo pasa por el store, así que «tests que lo alcanzan» por imports no discrimina (la mayoría del motor alcanza casi todos los tests); la columna útil es **tests directos**, los que lo importan y lo prueban por su nombre.

| Módulo | Importado por (src) | Tests directos |
| --- | --- | --- |
| [types.ts](../src/engine/types.ts) | 627 | 503 |
| [store.ts](../src/store/store.ts) | 460 | 571 |
| [icons.tsx](../src/components/ui/icons.tsx) | 246 | 2 |
| [primitives.tsx](../src/components/ui/primitives.tsx) | 185 | 1 |
| [actions.ts](../src/engine/design/actions.ts) | 122 | 139 |
| [Popover.tsx](../src/components/ui/Popover.tsx) | 107 | 10 |
| [doc.ts](../src/engine/design/doc.ts) | 107 | 191 |
| [id.ts](../src/lib/id.ts) | 92 | 0 |
| [objectSelection.ts](../src/engine/design/objectSelection.ts) | 80 | 51 |
| [media.ts](../src/lib/media.ts) | 78 | 105 |
| [raster.ts](../src/engine/design/raster.ts) | 68 | 52 |
| [InlineControls.tsx](../src/components/designer/InlineControls.tsx) | 64 | 3 |
| [pages.ts](../src/engine/design/pages.ts) | 64 | 27 |
| [catalog.ts](../src/engine/catalog.ts) | 62 | 39 |
| [ops.ts](../src/engine/ops.ts) | 60 | 24 |
| [libraryTypes.ts](../src/engine/libraryTypes.ts) | 53 | 15 |
| [index.ts](../src/engine/params/index.ts) | 52 | 21 |
| [actions.ts](../src/engine/actions.ts) | 46 | 46 |
| [render.ts](../src/engine/design/render.ts) | 46 | 23 |
| [format.ts](../src/lib/format.ts) | 45 | 1 |

## Por área

| Área | Archivos | Tests que la importan directamente |
| --- | --- | --- |
| `src` | 2 | 0 |
| `src/components/assets` | 18 | 14 |
| `src/components/chat` | 30 | 35 |
| `src/components/composer` | 21 | 31 |
| `src/components/designer` | 199 | 127 |
| `src/components/gallery` | 16 | 17 |
| `src/components/node` | 35 | 50 |
| `src/components/omni` | 6 | 6 |
| `src/components/projects` | 10 | 1 |
| `src/components/shell` | 53 | 56 |
| `src/components/space` | 10 | 11 |
| `src/components/studio` | 10 | 13 |
| `src/components/ui` | 34 | 45 |
| `src/engine` | 121 | 614 |
| `src/engine/agent` | 70 | 201 |
| `src/engine/color` | 24 | 32 |
| `src/engine/commands` | 7 | 85 |
| `src/engine/design` | 251 | 393 |
| `src/engine/flow` | 23 | 123 |
| `src/engine/fx` | 8 | 17 |
| `src/engine/gpu` | 7 | 2 |
| `src/engine/guides` | 1 | 1 |
| `src/engine/mcp` | 3 | 3 |
| `src/engine/money` | 4 | 14 |
| `src/engine/nodecore` | 23 | 59 |
| `src/engine/nodes` | 8 | 38 |
| `src/engine/params` | 9 | 21 |
| `src/engine/pdf` | 5 | 4 |
| `src/engine/planSteps` | 19 | 5 |
| `src/engine/providers` | 20 | 113 |
| `src/engine/skills` | 8 | 17 |
| `src/lib` | 51 | 636 |
| `src/store` | 26 | 577 |

349 de 1132 módulos no tienen ningún test que los importe directamente.

## Sin ningún test que los alcance

- [App.tsx](../src/App.tsx)
- [CreateSpace.tsx](../src/components/space/CreateSpace.tsx)
- [ToolsSpace.tsx](../src/components/space/ToolsSpace.tsx)
- [codes.commands.ts](../src/engine/design/codes/codes.commands.ts)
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
- [fonts.commands.ts](../src/engine/design/fonts/fonts.commands.ts)
- [objectMenu.commands.ts](../src/engine/design/objectMenu.commands.ts)
- [objectOps.commands.ts](../src/engine/design/objectOps.commands.ts)
- [paint.commands.ts](../src/engine/design/paint.commands.ts)
- [pdfx4.commands.ts](../src/engine/design/pdfx4.commands.ts)
- [proof.commands.ts](../src/engine/design/proof.commands.ts)
- [commands.ts](../src/engine/mcp/commands.ts)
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
- [pdf.commands.ts](../src/engine/pdf/pdf.commands.ts)
- [canvasPng.worker.ts](../src/lib/canvasPng.worker.ts)
- [designerBench.ts](../src/lib/designerBench.ts)
- [designerBenchProfessionalRun.ts](../src/lib/designerBenchProfessionalRun.ts)
- [save.worker.ts](../src/lib/save.worker.ts)
- [main.tsx](../src/main.tsx)
