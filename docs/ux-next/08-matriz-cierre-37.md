# UX-F1 audit closure matrix

Baseline `5029e17a`. The original adversarial suite reported 19 failures across 19 tests. The baseline confirms the original assertions only. The table records closure evidence for each case as it becomes available.

| # | Case | Status | Code location | Executed check and measured result |
|---|---|---|---|---|
| 1 | Crop and Photo Develop | Focused tests passed | `src/engine/design/canvasSize.ts` | `tests/adversarial-ux-f1-develop.test.ts:15`. Cold export assertion passes; actual RAW-to-EXR journey pending. |
| 2 | Premultiplied alpha | Focused tests passed | `src/engine/color/developEngine.ts` | `tests/adversarial-ux-f1-develop.test.ts:46`. Premultiplied pixel assertion passes; color-managed browser sample comparison pending. |
| 3 | Undo/Redo with Develop closed | Focused tests passed | `src/engine/design/actions.ts` | `tests/adversarial-ux-f1-develop.test.ts:81`. Undo/redo store assertions pass; closed-panel browser gesture pending. |
| 4 | Failed auto-develop history | Focused tests passed | `src/engine/color/developEngine.ts` | `tests/adversarial-ux-f1-develop.test.ts:104`. Failed initialization leaves history unchanged in the test. |
| 5 | Develop command history | Focused tests passed | `src/engine/design/develop.commands.ts` | `tests/adversarial-ux-f1-develop.test.ts:161`. Develop command records history in the test. |
| 6 | Deleted layer hydration | Focused tests passed | `src/engine/color/developEngine.ts` | `tests/adversarial-ux-f1-async.test.ts:10`. Deleted-layer race fixture passes. |
| 7 | Concurrent Develop initialization | Focused tests passed | `src/engine/color/developEngine.ts` | `tests/adversarial-ux-f1-async.test.ts:33`. Concurrent exposure and contrast fixture passes. |
| 8 | Out-of-bounds crop | Focused tests passed | `src/engine/design/canvasSize.ts` | `tests/adversarial-ux-f1-audio.test.ts:14`. Out-of-bounds crop rejects in the command fixture. |
| 9 | Out-of-bounds WAV trim | Focused tests passed | `src/lib/audioTrim.ts` | `tests/adversarial-ux-f1-audio.test.ts:29`. Out-of-range trim rejects in the fixture. |
| 10 | PCM16 and finite gain | Focused tests passed | `src/lib/audioTrim.ts` | `tests/adversarial-ux-f1-audio.test.ts:66`. Expanded finite gain and PCM checks pass. |
| 11 | Short SFX trim | Focused tests passed | `src/components/assets/QuickMediaTrim.tsx` | `tests/adversarial-ux-f1-audio.test.ts:103`. 40 ms range fixture passes; browser trim save pending. |
| 12 | Lost pen focus | Focused tests passed | `src/components/designer/touchGestures.ts` | `tests/adversarial-ux-f1-designer.test.ts:18`. Lost-pen simulation passes. |
| 13 | Lost touch pointers | Focused tests passed | `src/components/designer/touchGestures.ts` | `tests/adversarial-ux-f1-designer.test.ts:37`. Lost-touch simulation passes. |
| 14 | Manual camera text | Focused tests passed | `src/components/composer/videoDirector.ts` | `tests/adversarial-ux-f1-designer.test.ts:57`. Custom camera text round-trip passes. |
| 15 | Video image roles and attachments | Focused tests passed | `src/components/composer/VideoDirectorBar.tsx` | `tests/adversarial-ux-f1-designer.test.ts:81`. Expanded frame and attachment checks pass. |
| 16 | Context strip visibility and Photo switch | Focused tests passed | `src/components/designer/ContextualActionStrip.tsx` | `tests/adversarial-ux-f1-designer.test.ts:210`. Hidden-layer assertion passes; Photo transition needs direct evidence. |
| 17 | Context strip selection | Focused tests passed | `src/components/designer/ContextualActionStrip.tsx` | `tests/adversarial-ux-f1-designer.test.ts:245`. Single and multiple picked shape assertions pass. |
| 18 | Crop overlay transforms and zoom | Focused tests passed | `src/components/designer/CropOverlay.tsx` | `tests/adversarial-ux-f1-designer.test.ts:332`. Zoom and transformed view checks pass; live handles pending. |
| 19 | Mobile modules and Escape | Focused tests passed | `src/components/designer/MobileBottomSheet.tsx` | `tests/adversarial-ux-f1-designer.test.ts:385`. Module and nested Escape assertions pass; mobile sheet geometry pending. |
| 20 | Crop Apply clearance | Browser gap | `src/components/designer/CropOverlay.tsx` | Canva did not exercise the Studio canvas toolbar; the mobile sheet Apply began below its viewport. |
| 21 | Video camera and Audio transition | Focused tests passed | `src/engine/directModel.ts` | Mode round-trip retained camera and attachments; audio excluded visual references and camera. Trim metadata remains unverified. |
| 22 | Layout entries | Focused tests passed | `src/components/designer/toolboxModel.ts` | Grid and Templates are absent in the tested model; Canva opened Sizes and Guides. |
| 23 | Prompt-based video label | Focused tests passed | `src/engine/ops.ts` | Operation label regression passed; independent browser entry was not tested. |
| 24 | Mobile sidebar | Partial browser evidence | `src/components/shell/Sidebar.tsx` | Narrow-screen test passed; Illustrator mobile canvas spans x=0 to 390. |
| 25 | Horizontal dock drag | Focused tests passed | `src/components/designer/ToolDock.tsx` | Synthetic touch drag did not activate Pan; real gesture remained inconclusive. |
| 26 | Mobile color popover close | Focused tests passed | `src/components/designer/InlineControls.tsx` | Synthetic Done click closed the color popover; mobile visibility remains unverified. |
| 27 | Existing shape attributes | Browser gap | `src/components/designer/ShapeLookFields.tsx` | Field presence inspected; updating an existing shape through each control remains unverified. |
| 28 | Existing text attributes | Focused tests passed | `src/components/designer/TokenFields.tsx` | Formatting fields appear for existing text; Canva edited text, but format edits need direct verification. |
| 29 | Color target | Partial browser evidence | `src/components/designer/ColorModule.tsx` | Lab fill test passed without changing stroke; Illustrator exercised fill. CMYK and stroke remain unverified. |
| 30 | Align and distribute | Partial browser evidence | `src/components/designer/PanelExtraModules.tsx` | Canva saw Align in Transform & Page; alignment and distribution effects were not checked. |
| 31 | Initial design tool | Focused tests passed | `src/components/designer/DocumentMenu.tsx` | Creation from Design while in Pan starts Select; Photo preserves Pan. |
| 32 | Point-by-point Bézier pen | Implemented, browser pending | `src/components/designer/Stage.tsx:109` | 24/24 focused Bézier and toolbox checks; 22/22 integration gates. Illustrator drew a closed path with dragged handles and entered node editing. SVG contains a cubic path. Enter closure and full edit round-trip remain unverified. |
| 33 | Node mode controls | Browser gap | `src/components/designer/NodeEditBar.tsx` | Illustrator entered node editing; Node/Segment/Face reachability was not measured. |
| 34 | Node help banner | Browser gap | `src/styles/designer-persona.css` | Responsive positions updated; inspector clearance was not measured for this banner. |
| 35 | Shape Builder controls | Browser gap | `src/styles/shape-builder.css` | Responsive positions updated; trial did not reach Shape Builder. |
| 36 | Tablet quick controls | Browser gap | `src/components/designer/ThumbQuickRail.tsx` | Changes integrated; real brush, eraser and lineart size/opacity need verification. |
| 37 | New document size, units and profiles | Focused tests passed | `src/components/designer/DocumentMenu.tsx` | Creation tests passed for px, mm and in. Creation offers RGB working profiles, with separate soft proof. |

## Browser evidence at 50b1841a

The Canva trial used 1440 × 900, 820 × 1180 and 390 × 844. It edited a text layer and set the page background through Layout. At 390 × 844 the Crop action opened Transform & Page. The Crop button began at y=800 and the Apply control began at y=1175.53; scrolling reachability and the separate canvas overlay still need direct proof. At tablet size the observed canvas was about 49 × 60 pixels at 6% zoom. The app displayed “Error saving · Disk copy pending”; no JavaScript errors were captured.

Both PNG downloads decoded to 864 × 1080 RGBA. PNG8 reported 8-bit and pixel (0,0) as (16,42,67). PNG16 reported 16-bit, an embedded ICC profile and raw channel percentages of (1.55,16.77,27.09). Converted through its embedded ICC profile to local sRGB and reduced to 8 bits, the PNG16 pixel was (3,42,69), compared with (16,42,67) in PNG8. Color equivalence is unverified.

### Illustrator trial

The observer drew a closed and filled Bézier path with click-drag nodes (selection about 102 × 116 document pixels), entered node editing and exercised fill color. The SVG has an 864 × 1080 viewBox and a path with cubic commands. The PDF has one 648 × 810 pt page; a 1080-pixel rasterization produced 864 × 1080, 1293 colors and pixel (0,0) RGB (31,28,74). Shape Builder, alignment, text, units and closing a path with Enter were not exercised in this trial.

At 390 × 844, the canvas surface was x=0, y=48, w=390, h=796. The Done, Edit, Tools and Hide prompt boxes had no direct overlap in that state. At 820 × 1180 the display again fit the page to roughly 49 × 60 px. The targeted inspector clearance for the Crop, node and Shape Builder bars remains unverified. Browser page errors were empty. The saving warning was visible before the experiment.
