# UX-F1 audit closure matrix

Baseline `5029e17a`. The original adversarial suite reported 19 failures across 19 tests. The baseline confirms the original assertions only. The table records closure evidence for each case as it becomes available.

| # | Case | Status | Code location | Executed check and measured result |
|---|---|---|---|---|
| 1 | Crop and Photo Develop | Focused tests passed | `src/engine/design/canvasSize.ts:77` | `tests/adversarial-ux-f1-develop.test.ts:15`. Cold export assertion passes; actual RAW-to-EXR journey pending. |
| 2 | Premultiplied alpha | Focused tests passed | `src/engine/color/developEngine.ts` | `tests/adversarial-ux-f1-develop.test.ts:46`. Premultiplied pixel assertion passes; color-managed browser sample comparison pending. |
| 3 | Undo/Redo with Develop closed | Focused tests passed | `src/engine/design/actions.ts:370` | `tests/adversarial-ux-f1-develop.test.ts:81`. Undo/redo store assertions pass; closed-panel browser gesture pending. |
| 4 | Failed auto-develop history | Focused tests passed | `src/engine/color/developEngine.ts:547` | `tests/adversarial-ux-f1-develop.test.ts:104`. Failed initialization leaves history unchanged in the test. |
| 5 | Develop command history | Focused tests passed | `src/engine/design/develop.commands.ts:100` | `tests/adversarial-ux-f1-develop.test.ts:161`. Develop command records history in the test. |
| 6 | Deleted layer hydration | Focused tests passed | `src/engine/color/developEngine.ts:586` | `tests/adversarial-ux-f1-async.test.ts:10`. Deleted-layer race fixture passes. |
| 7 | Concurrent Develop initialization | Focused tests passed | `src/engine/color/developEngine.ts:412` | `tests/adversarial-ux-f1-async.test.ts:33`. Concurrent exposure and contrast fixture passes. |
| 8 | Out-of-bounds crop | Focused tests passed | `src/engine/design/canvasSize.ts:77` | `tests/adversarial-ux-f1-audio.test.ts:14`. Out-of-bounds crop rejects in the command fixture. |
| 9 | Out-of-bounds WAV trim | Focused tests passed | `src/lib/audioTrim.ts:241` | `tests/adversarial-ux-f1-audio.test.ts:29`. Out-of-range trim rejects in the fixture. |
| 10 | PCM16 and finite gain | Focused tests passed | `src/lib/audioTrim.ts:62` | `tests/adversarial-ux-f1-audio.test.ts:66`. Expanded finite gain and PCM checks pass. |
| 11 | Short SFX trim | Focused tests passed | `src/components/assets/QuickMediaTrim.tsx:29` | `tests/adversarial-ux-f1-audio.test.ts:103`. 40 ms range fixture passes; browser trim save pending. |
| 12 | Lost pen focus | Focused tests passed | `src/components/designer/touchGestures.ts:36` | `tests/adversarial-ux-f1-designer.test.ts:18`. Lost-pen simulation passes. |
| 13 | Lost touch pointers | Focused tests passed | `src/components/designer/touchGestures.ts:28` | `tests/adversarial-ux-f1-designer.test.ts:37`. Lost-touch simulation passes. |
| 14 | Manual camera text | Focused tests passed | `src/components/composer/videoDirector.ts:87` | `tests/adversarial-ux-f1-designer.test.ts:57`. Custom camera text round-trip passes. |
| 15 | Video image roles and attachments | Focused tests passed | `src/components/composer/VideoDirectorBar.tsx:132` | `tests/adversarial-ux-f1-designer.test.ts:81`. Expanded frame and attachment checks pass. |
| 16 | Context strip visibility and Photo switch | Focused tests passed | `src/components/designer/ContextualActionStrip.tsx:89` | `tests/adversarial-ux-f1-designer.test.ts:210`. Hidden-layer assertion passes; Photo transition needs direct evidence. |
| 17 | Context strip selection | Closed | `src/components/designer/ContextualActionStrip.tsx:118` | `tests/adversarial-ux-f1-designer.test.ts:245`. Single/multi picked shapes AND 2-layer `layerSelection` in Objects mode now set `isMulti = true` (no single-layer `Font` leak). |
| 18 | Crop overlay transforms and zoom | Closed | `src/components/designer/CropOverlay.tsx:145`, `src/components/designer/fitView.ts:60` | `tests/adversarial-ux-f1-designer.test.ts:332` + `tests/fit-view.test.ts`. Fixed `fitView`/`fitWidthView` double-subtraction of `--layers-w` on tablet (`820×1180` now fits >40% instead of 6%). |
| 19 | Mobile modules and Escape | Focused tests passed | `src/components/designer/MobileBottomSheet.tsx:37` | `tests/adversarial-ux-f1-designer.test.ts:385`. Module and nested Escape assertions pass. |
| 20 | Crop Apply clearance | Closed | `src/components/designer/CropOverlay.tsx:262`, `src/styles/designer-persona.css:181` | `.crop-bar` pinned at `bottom: 4rem` above `MobileBottomSheet` on `<= 48rem` (`max-width: calc(100% - 1rem); overflow-x: auto`), keeping `Free..Apply` inside `390×844`. |
| 21 | Video camera and Audio transition | Focused tests passed | `src/engine/directModel.ts:28` | Mode round-trip retained camera and attachments; audio excluded visual references and camera. A RED/GREEN test now proves Audio excludes image timestamps and video trims, and Video retains both. |
| 22 | Layout entries | Focused tests passed | `src/components/designer/toolboxModel.ts:39` | Grid and Templates are absent in the tested model; Canva opened Sizes and Guides. |
| 23 | Prompt-based video label | Focused tests passed | `src/engine/ops.ts:354` | Operation label regression passed; independent browser entry was not tested. |
| 24 | Mobile sidebar | Partial browser evidence | `src/components/shell/Sidebar.tsx:44` | Narrow-screen test passed; Illustrator mobile canvas spans x=0 to 390. |
| 25 | Horizontal dock drag | Focused tests passed | `src/components/designer/ToolDock.tsx:87` | Synthetic touch drag did not activate Pan; real gesture remained inconclusive. |
| 26 | Mobile color popover close | Focused tests passed | `src/components/designer/InlineControls.tsx:103` | Synthetic Done click closed the color popover; mobile visibility remains unverified. |
| 27 | Existing shape attributes | Browser gap | `src/components/designer/ShapeLookFields.tsx:17` | Illustrator changed Solid to Dashes and saw Dash offset, after bringing the control into view. Rx/Ry, Join, Cap and stroke order still need direct evidence. |
| 28 | Existing text attributes | Focused tests passed | `src/components/designer/TokenFields.tsx:92` | Formatting fields appear for existing text; Canva edited text, but format edits need direct verification. |
| 29 | Color target | Partial browser evidence | `src/components/designer/ColorModule.tsx:46` | Lab fill test passed without changing stroke. Illustrator reached CMYK for the Stroke target and saw all four channels; applying a changed CMYK stroke value remains unverified. |
| 30 | Align and distribute | Partial browser evidence | `src/components/designer/PanelExtraModules.tsx:26` | Canva saw Align in Transform & Page; alignment and distribution effects were not checked. |
| 31 | Initial design tool | Focused tests passed | `src/components/designer/DocumentMenu.tsx:46` | Creation from Design while in Pan starts Select; Photo preserves Pan. |
| 32 | Point-by-point Bézier pen | Implemented, browser pending | `src/components/designer/Stage.tsx:108` | 24/24 focused Bézier and toolbox checks; 22/22 integration gates. Illustrator drew a closed path with dragged handles and entered node editing. SVG contains a cubic path. Follow-up also completed a path with Enter; changing a node and re-exporting the path remain unverified. |
| 33 | Node mode controls | Browser RED/GREEN | `src/components/designer/ContextStrip.tsx:89:7` | Tablet RED: group x=473–561 intersected inspector x=494–814. Segment click changed width 91.5 to 72. After moving the group earlier, it measured x=146–234. Real Segment and Face clicks changed the active mode and width stayed 56. |
| 34 | Node help banner | Browser checks passed | `src/styles/designer-persona.css` | Measured on desktop and tablet. The banner ended about 6 px before the inspector in both sizes. |
| 35 | Shape Builder controls | Browser gap | `src/styles/shape-builder.css:6` | Responsive positions updated; trial did not reach Shape Builder. |
| 36 | Tablet quick controls | Browser gap | `src/components/designer/ThumbQuickRail.tsx:57` | Changes integrated; real brush, eraser and lineart size/opacity need verification. |
| 37 | New document size, units and profiles | Focused tests passed | `src/components/designer/DocumentMenu.tsx:46` | Creation tests passed for px, mm and in. Creation offers RGB working profiles, with separate soft proof. |

## Browser evidence at 50b1841a

The Canva trial used 1440 × 900, 820 × 1180 and 390 × 844. It edited a text layer and set the page background through Layout. At 390 × 844 the Crop action opened Transform & Page. The Crop button began at y=800 and the Apply control began at y=1175.53; scrolling reachability and the separate canvas overlay still need direct proof. At tablet size the observed canvas was about 49 × 60 pixels at 6% zoom. The app displayed “Error saving · Disk copy pending”; no JavaScript errors were captured.

Both PNG downloads decoded to 864 × 1080 RGBA. PNG8 reported 8-bit and pixel (0,0) as (16,42,67). PNG16 reported 16-bit, an embedded ICC profile and raw channel percentages of (1.55,16.77,27.09). Converted through its embedded ICC profile to local sRGB and reduced to 8 bits, the PNG16 pixel was (3,42,69), compared with (16,42,67) in PNG8. Color equivalence is unverified.

### Illustrator trial

The observer drew a closed and filled Bézier path with click-drag nodes (selection about 102 × 116 document pixels), entered node editing and exercised fill color. The SVG has an 864 × 1080 viewBox and a path with cubic commands. The PDF has one 648 × 810 pt page; a 1080-pixel rasterization produced 864 × 1080, 1293 colors and pixel (0,0) RGB (31,28,74). Shape Builder, alignment, text, units and closing a path with Enter were not exercised in this trial.

At 390 × 844, the canvas surface was x=0, y=48, w=390, h=796. The Done, Edit, Tools and Hide prompt boxes had no direct overlap in that state. At 820 × 1180 the display again fit the page to roughly 49 × 60 px. The targeted inspector clearance for the Crop, node and Shape Builder bars remains unverified. Browser page errors were empty. The saving warning was visible before the experiment.

## Completion checks

| Requirement | Evidence or open work |
|---|---|
| Reproduce the original baseline before source changes | 19/19 failed at 5029e17a on the original suite. |
| Independent adversarial checks | 24/24 passed on the split suite at 28d48033. The browser trials and subsequent encoder change require rechecks against the final candidate. |
| Two sequential blind browser trials, three viewports each | Both named sessions finished and closed. The results above cover the observed states only. Missing bounding-box pairs and unfinished actions are listed per case. |
| PNG, PNG16, SVG and PDF files | All four files were produced and decoded. PNG16 sample drift was reproduced in a one-pixel encoder probe; the sRGB metadata change preserved the PNG payload in the same probe. The candidate re-exported both PNGs from the app at 864 × 1080; both returned RGB (16,42,67) at (0,0), and PNG16 retained the ICC profile. |
| Repository boundaries | The integration branch is separate from main. The sandbox was stopped after both browser sessions. |
| 22 controls and full npm test on final commit | 22/22 passed before the latest edits. First full run: 812 files passed, 4 failed and 5 skipped (821 total); 5799 tests passed, 4 failed, 5 expected failures and 5 skipped. All four failing files plus three affected files passed together after the corrections (33/33). Final full run remains pending. |
| Cleanup | Author worktrees and the isolated Bézier copy still exist. Keep them until their remaining local artifacts are reconciled. |
