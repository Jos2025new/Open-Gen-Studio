# Handoff: task/designer-menus (2026-12-13)

All work is committed. No agents or processes are running. Nothing is merged into main and nothing is pushed (merging into main needs the user's explicit yes). Rules: Open_Gen_Studio/AGENTS.md plus ~/.local/share/ogs-workers/brief-designer-menus-comun.md. Never work in the Open_Gen_Studio folder or touch data/. Never change the functions listed in docs/persistencia-protegida.md. Reply to the user in Spanish, concisely.

## State
- **Integrated branch:** `task/designer-menus` @ 476b6aae, worktree `../ogs-designer-menus`. It holds lotes 1-5 (each reviewed by another model and fixed) and the check-all fixes.
  - The full `npm test`: 6194 tests passed and 1 failed, a stale line ref in docs/pendientes-gui.md. It is fixed and `tests/studio-designer` passes 19/19. The full suite has not been rerun since.
  - Logs: logs/20261213-designer-menus-npmtest{,2}.log.
- The audit and versatility reports are in /tmp/claude-1000/s/779304147197/scratchpad/{auditoria,versatilidad}-designer-menus.md (temporary).
- The user's decisions are in memory: designer-menus-decisions.md.

## Lot worktrees (all already merged; they can be removed)
`ogs-dm-datos`, `ogs-dm-velocidad`, `ogs-dm-portapapeles`, `ogs-dm-superficie`, `ogs-dm-agente`, `ogs-dm-checks`.

## Pages: decision revised by the user (current)
- **Inkscape model:** one doc = an infinite canvas with several **pages**. An artboard is the same thing as a page, and they interoperate. A page = a rect + a name + an optional background, which is a rendered rect drawn or not.
- Objects sit on or off any page.
- Export a page, all pages, the selection or an object, each with or without background.
- Single history. No data migration: page 1 = the current width/height/background.
- **Brief with the decided model, the coupling map (file:line) and phases:** `brief-dm-lote6b-lienzo-spike.md`.
- **Spike:** worktree `../ogs-dm-lienzo`, branch `task/dm-lienzo-spike` @ d642a5aa. It was barely started: a WIP commit adds `pages?` to `docType.ts`.
  - NEXT: Phase 1, measuring render A (a bounded world box) against B (viewport composition).
  - Then report to the user and build Phase 2 only after their go.
- **Superseded:** the branches `task/dm-paginas-a`, `task/dm-paginas-b` and `task/dm-paginas-spike` (worktree `../ogs-dm-paginas`). Reusable from them: the bench scene `tests/helpers/pagesScene.ts`.
- **Reference:** vectorcraft (Rust, MIT/Apache) at ~/Descargas/Various/vectorcraft-main, for design only.

## Remaining plan after pages
- **Trash** for deleted documents (deleting a page = undo; deleting a doc = trash).
- **Lot 7:**
  - Recolor preview, palette import, more Pathfinder ops (trim, minus back, crop, outline), inverse mask, divide objects below.
  - Layout grids (columns/rows), grid per document, guide colour, guide from an object.
- **Lot 8:** live links (global colours via tokens, live booleans, template placeholders, gradient masks). Needs a separate decision from the user.
- **Lot 9, tests and docs:**
  - History 089 counts (39 commits / 36 commands); the booleanas.md body; the user guide.
  - Restore the oracle tests/fixtures/old-pathBoolean.ts; UI component tests.
  - Files near 30 KB: docs/README.md, docs/pendientes.md, render.ts at 29992 B.
  - A new history entry for this work.
- **Known leftovers:**
  - Paste properties has no «Text» part.
  - Pasted SVG loses layer opacity, blend, hidden and groups.
  - «More…» expands in place instead of opening a Library picker.
- **Delivery:** run `npm test` once, then report the branch to the user as ready.
