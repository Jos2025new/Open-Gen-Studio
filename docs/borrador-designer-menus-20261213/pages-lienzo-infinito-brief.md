# Lote 6b: infinite canvas with pages (Inkscape model). Measured spike, then decision

Read the common rules first: ~/.local/share/ogs-workers/brief-designer-menus-comun.md. They also apply here.

Worktree: /home/samuel/Documentos/Projects/My New App/ogs-dm-lienzo (branch task/dm-lienzo-spike, from task/designer-menus 476b6aae). Make branches `task/dm-lienzo-a` and `task/dm-lienzo-b` from it.

## What the user wants (their words, summarized)
The Designer works like Inkscape, keeping everything we have:
- An infinite canvas sits behind everything. A document holds several **pages**. «Page» is the name in the UI and the commands; Illustrator's artboards are the same thing.
- A page is only a rectangle with a name and an optional background (fill). The background is effectively a rendered rectangle delimiting the page's area, drawn or not.
- Objects live on the canvas, on or off any page. Membership is geometry only, by overlap; there is no parent reference.
- Export: one page, all pages, the selection or one object, each with or without background.
- Single history: adding, deleting, moving or resizing a page is one undo step.

## Decided model (do not re-litigate)
- `DesignDoc` gains optional `pages?: Page[]`, where `Page = { id, name, x, y, width, height, background: string | null }`.
  - Page 1 is the existing `width`, `height` and `background` at (0,0). Old docs have no `pages` and behave exactly as today. There is NO data migration.
  - Pages are kept in sync through one helper: `pagesOf(doc)` returns page 1 derived from the top fields, plus the extra pages.
- All layers stay in `doc.layers`, in world coordinates; that is why the save guard and Library see everything.
- Raster layers already carry `x,y,width,height`, so a layer can sit anywhere. New raster layers are born the size of the **active page**, at its position.
- NO changes to `raster.ts` functions or to anything else listed in docs/persistencia-protegida.md. If something seems to need one, stop and report.
- Reference (design only, Rust, MIT/Apache; do not run anything from it): /home/samuel/Descargas/Various/vectorcraft-main.
  - Artboards are rect + colour + id: `crates/doc/src/artboard.rs`.
  - Export of a selection or object as a temporary doc with one synthetic page at the visual bounds: `crates/engine/src/cmd/fileio/export.rs:109,151,226,241`.
  - The background is added only to the temporary copy: `with_artboard_fills`.
  - The paper is painted by the UI and the content is rendered transparent on top: `crates/ui-egui/src/canvas.rs:659-733`.

## Where the canvas is coupled to the page today (from the map, in src/)
- Render clips to the page and caches by W×H: `render.ts:239-241,258,348,354,410`, `retainedPage.ts:25` (`clipTo`), `composeFx`, `stageCanvas.ts:79-108` (checkerboard and paper), `solidPageFill.ts`.
- The stage draws nothing outside the page (CSS `--bg-canvas`): `Stage.tsx`, `stageState.ts`, `fitView.ts:11-45`, `NavigatorModule.tsx:99-192`, `DocPageActions.tsx`, `CropOverlay.tsx`.
- Export clamps to the page: `exportJob.ts:36-104` (`exportArea`, `clampBox`), `exportRaster.ts:20-95`, `export.ts:199,323` (SVG clipPath), `exportDesign.ts`.
- The pixel selection mask has the doc's size: `pixelSelection.ts:230`, `selectionMove.ts:19,30`.
- Snap, rulers and guides: `snap.ts:54`, `snapSession.ts:42`, `StageRuler.tsx:26`, `guides.ts:53`. Align to the page: `transform.ts:38,172`, `objectOps.ts:175`.
- The existing «New artboard» creates a separate doc: `docPages.ts:15`, `DocPageActions.tsx:39`, `designerTemplates.commands.ts:72`. The pages spike branches `task/dm-paginas-a/b` are superseded; you may reuse their bench scene `tests/helpers/pagesScene.ts`.

## Phase 1: the spike (≤ 60 min, report at minute 50)
Two render architectures, measured on the same scene (adapt pagesScene: 1 doc, 10 pages laid out in a row, 200 vector shapes + 20 raster layers spread across them, some off-page):
- **A, world box:** keep today's composition and caches, but in a bounded world rectangle. That rectangle is the union of the pages and the content bounds, with an origin offset instead of (0,0,W,H). The stage paints the page papers and shadows; the content is composed transparent on top.
- **B, viewport composition:** compose only the visible viewport at view scale (true infinite), with the cache keyed by view. The papers are painted the same way.

Measure both:
1. Pan step and zoom step time on the 10-page scene (median of 20).
2. Peak canvas/buffer memory: pixels allocated by the composition caches, zoomed out to fit all pages and zoomed in on one page.
3. Time to export 1 page, all 10, and the selection, with and without background.
4. The number of files and contracts each one must touch (from `vitest related`), and whether either needs a protected function.
5. Correctness: an object half off a page renders fully on the canvas; a page export crops it to the page; an object export ignores pages entirely.

Report the A/B table, the risks and a recommendation. Phase 1 output: branches `task/dm-lienzo-a` and `task/dm-lienzo-b` with the prototypes and bench tests, plus `~/.local/share/ogs-workers/bus/20261213-lote6b-lienzo-spike.md`.

## Phase 2 (only after the orchestrator's go): the real build, in this order
1. Model: `pages`, `pagesOf`, the active page and its ids; old docs unchanged.
2. Render/stage: the infinite canvas, page papers with a 2-step shadow, «clip view to pages» and «hide pages» toggles, fit to page or to all pages, the Navigator.
3. Page operations, each one undo step:
   - add (same size, 20 px to the right of the last page), duplicate (optionally with its objects), delete (keeps ≥ 1; objects stay on the canvas), rename, reorder;
   - move and resize with handles in a Page tool, optionally moving the objects fully inside;
   - fit to selection and fit to content;
   - a background colour per page, or none.
4. UI: a pages strip/list with thumbnails, «+», a «…» menu per page and keyboard support. The old «New artboard» now adds a page. `DocumentPicker` keeps listing documents.
5. Export: target = page / all pages (one file each, or multi-page PDF if exportPrint supports it) / selection / object, with a «Background» toggle. Bounds include stroke and effects. One path: a temporary doc with one synthetic page.
6. Interop: SVG export writes each page as `<inkscape:page>` inside `sodipodi:namedview`; SVG import reads `inkscape:page`, and Illustrator's artboards when present, into pages.
7. Snap to page edges and centres of every page, rulers relative to the active page, guides kept global. Align to the page uses the page under the selection.
8. Commands `designer.page.list/add/duplicate/delete/rename/move/resize/fit/set_background/select` with descriptions; the counts, hash and check-commands updated.
9. Tests: a write+read round trip of `pages`; an old doc without pages is unchanged; undo of each op; export with/without background; SVG round trip of the pages.

Each part gets its own commit. `free -h` before tests, `--maxWorkers=1`, no background processes. Report in Spanish, ≤ 50 lines.
