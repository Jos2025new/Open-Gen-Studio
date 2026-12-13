/** Checked by map.mjs: pages in SVG, the optional page fields of a document, the trash and the grid / global-color fields. */
export default [
  {
    id: 'pages-svg-roundtrip',
    what: 'Las pages viajan en el SVG como `sodipodi:namedview` (pagesNamedViewSvg, al exportar) y se leen de vuelta con parseSvgPages (al importar, también artboards de Illustrator): un lado sin el otro pierde las pages.',
    sides: [
      ['src/engine/design/pagesSvg.ts', 'export function pagesNamedViewSvg'],
      ['src/engine/design/pagesSvg.ts', 'export function parseSvgPages'],
      ['src/engine/design/export.ts', 'pagesNamedViewSvg(doc, xmlEscape)'],
      ['src/engine/design/svgImport/index.ts', 'parseSvgPages(text)'],
    ],
    tests: ['tests/designer-pages-export-svg.test.ts'],
  },
  {
    id: 'doc-pages-fields',
    what: 'Campos opcionales `page1` y `pages` del documento: sin ellos hay una page derivada de width/height/background (sin migración). Quien los escribe (withPages, que usa pageOps) y quien los lee (pagesOf, el escenario, la exportación) comparten la derivación de pages.ts.',
    sides: [
      ['src/engine/design/docType.ts', 'page1?: {'],
      ['src/engine/design/docType.ts', 'pages?: Page[];'],
      ['src/engine/design/pages.ts', 'export function pagesOf'],
      ['src/engine/design/pages.ts', 'export function withPages'],
      ['src/engine/design/pageOps.ts', 'withPages(doc'],
      ['src/components/designer/stageCanvas.ts', 'page1'],
      ['src/engine/design/pagesExport.ts', 'page1: undefined'],
    ],
    tests: ['tests/designer-pages.test.ts', 'tests/doc-pages.test.ts', 'tests/designer-pages-export-svg.test.ts'],
  },
  {
    id: 'doc-trashed-docs',
    what: 'La papelera de documentos (`session.trashedDocs`): deleteDoc la escribe, restaurar, purgar y vaciar la leen y la modifican, la lista del selector la muestra y los comandos `designer.doc.trash_*` la exponen; los buffers solo se liberan al purgar.',
    sides: [
      ['src/engine/types.ts', 'trashedDocs?: DesignDoc[];'],
      ['src/engine/design/docActions.ts', 'trashedDocs: nextTrash'],
      ['src/engine/design/docActions.ts', 'export function purgeTrashedDoc'],
      ['src/components/designer/DocumentPicker.tsx', 'trashedDocs'],
      ['src/components/designer/DesignerWorkspace.tsx', 'trashedDocs'],
      ['src/engine/design/commands.ts', "trashedDocs: 'designer.doc.trash_list'"],
    ],
    tests: ['tests/designer-trash.test.ts'],
  },
  {
    id: 'doc-grid-colors-fields',
    what: 'Campos opcionales `grid` (tamaño y dibujo de la cuadrícula del documento), `layoutGrids` (columnas y filas) y `globalColors` (muestras enlazadas): la tarjeta Guides & rulers y la paleta los escriben con layoutGrid.ts y globalColors.ts; el imán y el dibujo los leen; los comandos del agente llaman a las mismas funciones.',
    sides: [
      ['src/engine/design/docType.ts', 'grid?: DocGrid;'],
      ['src/engine/design/docType.ts', 'layoutGrids?: LayoutGrid[];'],
      ['src/engine/design/docType.ts', 'globalColors?: GlobalColor[];'],
      ['src/engine/design/layoutGrid.ts', 'export function setDocGrid'],
      ['src/engine/design/layoutGrid.ts', 'export function addLayoutGrid'],
      ['src/engine/design/globalColors.ts', 'export function updateGlobalColor'],
      ['src/engine/design/snapSession.ts', 'doc.layoutGrids'],
      ['src/engine/design/snapSession.ts', 'doc.grid'],
      ['src/components/designer/drawGuides.ts', 'doc.layoutGrids'],
      ['src/engine/design/designerGrids.commands.ts', "id: 'designer.grid.layout_add'"],
      ['src/engine/design/designerGlobalColors.commands.ts', "id: 'designer.global_color.bind'"],
    ],
    tests: ['tests/designer-layout-grids.test.ts', 'tests/designer-lote8-global-colors.test.ts', 'tests/designer-parity-r3c.test.ts'],
  },
];
