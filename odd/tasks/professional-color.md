# Professional color in Designer
One editable sheet follows the user from import to screen proof to delivery. The UI and external operators use the same document and commands.
Branch `task/color-profesional`, base `86ddd327`. First delivery is a runnable example. The full implementation spans multiple reviewable units. Verify each with related tests, then the full suite and the actual sandbox journey.

## Specs

- S1. “algo funcional que el usuario pueda recibir desde ya”: supply the RGB sheet as an openable file and the command sequence that makes its editable layers. Mark its actual color capabilities.
- S2. “que los agentes externos puedan manejar desde afuera como operadores desde otros harneses”: operate the same sheet through the existing local `ogs` executable, with explicit document/object IDs, discovery, verified results and existing user approvals.
- S3. “soporte y gestion funcional de color de grado profesional, visible con opciones claras en la interfaz”: preserve source profiles and paint values, show document color settings, simulate the print profile and deliver the selected output.
- S4. “se hara TODO AHORA”: include high-precision composition, RAW/HDR development, high-fidelity file I/O and press PDF in this initiative. Completion requires the full operator and human journeys.

## Tasks

| Unit | User and operator outcome | Proof and dependency |
|---|---|---|
| T0 · S1/S2 · done | Open the RGB sheet or create its editable equivalent with the supplied CLI recipe. Edit the black text or overlay opacity and read it back. | Start from an empty session. Check swatches, neutral steps, original opacity and the readback after a text color change. Deliver the file alongside the recipe. |
| T1 · S2/S3 · done | Import a tagged photo. Color settings show source and working profile, document precision, and policy for a missing profile. Expose inspect, assign, convert and register/load ICC actions in the existing command registry. Represent archive/profile identity by content. | After T0, reopen both a legacy sheet and a profiled sheet. Assign retains sample values. Convert preserves the in-gamut appearance within documented ΔE00 tolerance against an independent reference. Reopen a custom profile after the source file moves. Distribute only profiles whose terms allow bundling. |
| T2 · S2/S3 · done | Set an exact color on a named text run, fill, stroke or gradient stop. Add per-object inspection and paint updates by stable ID. Preserve model, channels and profile. Picker shows RGB/HSL/hex, Lab and ICC-derived CMYK for the chosen destination. | After T1, enter K-only text and a four-ink black; distinguish them after save, reopen and undo. A CLI edit updates the visible object; a UI edit is then read by ID. Mark precisely which operations retain original CMYK separations and which convert. |
| T3 · S2/S3 · planned | Choose a proof profile, rendering intent and black-point compensation. Toggle proof and gamut warning on the same canvas. Make view state inspectable and settable through the linked session. | After T1, test in-gamut and out-of-gamut patches. Toggling proof changes the display and leaves normal export pixels unchanged. Match reference CPU transforms before accelerating the preview LUT; test LUT interpolation and monitor/display conversion exactly once. |
| T4 · S2/S3/S4 · planned | Edit, blend and export in linear high precision. Introduce WebGPU with WebGL2 fallback, tiled buffers and bounded caches. Specify the working primaries, alpha convention, blend policy and actual precision per path. | After T1, prove a 16-bit ramp retains intermediate values through a real edit. A 32-bit master must retain float differences beyond half precision; use a full-precision path where required. Compare normal, transparent and FX layers to references and check legacy appearance. Re-run the documented 1,800 MB benchmark including export; report latency and hardware. |
| T5 · S2/S4 · planned | Import RAW/EXR, keep the immutable source, edit exposure in EV, white balance, highlights/shadows, contrast and view transform. Deliver Standard, AgX and ACES with a named configuration/version. Commands read and change the same versioned development settings as the UI. | After T1/T4, reopen two variants of one RAW. Compare source hash, neutral tones and detail from a known unclipped highlight at ±3 EV. Check scene-linear values above 1 in EXR before the display transform; distinguish master export and rendered appearance. |
| T6 · S2/S3/S4 · planned | Deliver PNG/TIFF 16-bit, RGB/CMYK TIFF, EXR half/float, lossless AVIF and existing WebP routes with truthful capabilities. Panel and operator choose preserve/convert, destination, depth and embed behavior where meaningful. | After T1/T4, inspect headers plus decoded samples with an independent reader. Test fine gradients, alpha, profiles or EXR chromaticities; verify lossless settings against the agreed channel representation. Exercise a real RAW from T5 through the final output. |
| T7 · S2/S3/S4 · planned | Deliver PDF/X-4 with managed colors or convert to the printer's specified CMYK. Preserve eligible ink numbers, embed the output intent, handle images, gradients, text, transparency groups, fonts and page boxes. | After T2 and the image conversion in T6, preflight the delivered PDF for PDF/X-4, inspect actual separations, check K-only text and transparency appearance. Keep the validator report with the file. Poppler/Ghostscript visual tests complement conformance checks. |
| T8 · S1/S2/S3/S4 · in-progress | A second harness can discover, edit and retrieve the requested export by an OGS-issued identifier. Build retrieval with the first new export, then reuse it for every format. The UI still offers its ordinary download. | Cross-cutting from T1; close after T7. Run UI→operator and operator→UI journeys on the same sheet, receive actual bytes, compare hashes and open the file independently. Exercise a stale ID, rejection and interrupted retrieval. |

### Using the first delivery

Open [the RGB sheet](../../examples/color/rgb-sheet.svg) in a browser, or import it using Designer’s **Import image**. To construct native editable layers in Designer, start `npm run dev:sandbox` in this worktree, open `http://127.0.0.1:5183`, choose Designer in the desired session and click **Link CLI to this tab**. From another local harness in this worktree run:

```sh
node scripts/ogs-cli.mjs status
node scripts/ogs-cli.mjs find --schema designer.layer.set
node scripts/ogs-cli.mjs run --file examples/color/rgb-sheet.json
```

Approve the create sequence in the linked tab. Its last result includes the new document ID and named layer IDs. Each invocation deliberately makes a new sheet. A subsequent call can update the layer named Black sample. Substitute the returned IDs:

```json
{"cmd":"designer.layer.set","on":{"doc":"DOCUMENT_ID"},"args":{"layer":"BLACK_SAMPLE_LAYER_ID","style":{"color":"#36454f"}}}
```

Read it back with `designer.doc.read` on the same document ID. The initial board uses RGB hex values, a neutral step wedge and a 50% overlay. Its black is RGB black. The existing `designer.doc.export` asks the browser to download; its success does not certify file receipt. The current bridge links one local sandbox tab, with human approval for writes. Other local harnesses can invoke the same executable using JSON on stdin or a file. Unattended operation, remote network access and enabling the bridge on real user data are separate deployment decisions.

### Implementation boundaries

- Reuse [ADR 0030](../../docs/decisions/0030-nucleo-de-comandos.md), Designer actions, schemas and the existing approval and undo paths. Proposed color commands are discoverable only when implemented. Carry document, object, asset and profile IDs instead of relying on selection. Return the effective channels, profile and precision; bound binary delivery and use opaque export IDs for retrieval.
- Start with one ICC reference implementation (LittleCMS is the candidate). Check browser/server parity on a small corpus before binding the UI to a particular package. Validate the actual codec build, profile distribution terms and individual format limits. Use the file format's native description of color. Store user-imported profiles with their document's dependencies.
- Use the existing [render decision](../../docs/decision-motor.md) and [Designer controls map](../../docs/designer-controles/documentos.md). Each unit ships a usable UI action, corresponding command, example and verification. Keep tests on synthetic or redistributable inputs in the sandbox. Approval remains necessary before changes in protected persistence surfaces. Worktree delivery stays local.
- The final sheet extends this RGB sample with a profiled photograph, two black recipes, a transparent gradient, a high-depth ramp and linked RAW/HDR variants. Close the initiative only after the same document reopens and produces inspectable screen, photographic and press outputs from both routes.

## Log

- L1. “Podemos empezar como dices pero con un plan completo de todo lo que se hara y anclandolo completamente a algo funcional que el usuario pueda recibir desde ya y que los agentes externos puedan manejar desde afuera como operadores desde otros harneses..”
- Base. The sandbox CLI already shares a live document with Designer. Existing command discovery and layer operations cover the first RGB sheet. Per-object paint inspection/editing, professional color support and artifact retrieval remain implementation tasks.
- L2. T0 verified live in sandbox (`npm run dev:sandbox`, Playwright + `scripts/ogs-cli.mjs` status/find/run/layer.set/doc.read with UI approvals, `Black sample` `#000000` → `#36454f`, `Blue overlay` opacity `0.5`), `examples/color/rgb-sheet.svg` loaded cleanly in Chromium, `npm run typecheck` + `scripts/check-all.mjs` (22/22) + `vitest run` (779 passed, 5 skipped / 5604 passed, 5 expected fail, 5 skipped; 0 failures).
- L3. T1 verified live in sandbox (`npm run dev:sandbox`, Playwright + `scripts/ogs-cli.mjs`): discovered all 6 `designer.color.*` commands, verified `ColorSetupControl` topbar pill (`sRGB · 8b`) & popover, `assign` to `builtin:display-p3` retained `#ff0000`, `convert` via LittleCMS WASM transformed `#ff0000` → `#ea3323` and back to `#ff0000`, registered custom ICC by SHA-256 (`icc:cb51de38…`), and imported a Display P3-tagged PNG with `Display P3` detected in `designer.color.inspect` and `ColorSetupControl` (0 page errors). Unit/smoke tests: `tests/color-*.test.ts` + `tests/commands-smoke.test.ts` PASS, `typecheck` + `check-all.mjs` (22/22) + `npm run build` PASS.
- L4. T2 + T8 base verified live in sandbox (`npm run dev:sandbox`, Playwright + `scripts/ogs-cli.mjs`, 0 page errors): discovered `designer.object.list`, `designer.paint.inspect`, `designer.paint.set`, and `designer.doc.export_artifact`; set K-only `[0,0,0,1]` (`#1b1b19`) vs 4-ink `[0.6,0.4,0.4,1]` (`#000706`) FOGRA39 CMYK black by ID and confirmed verbatim persistence across browser reload with `preserves_cmyk: true` + Lab/CMYK readback; verified Color Picker `HSLA | RGBA | Lab | CMYK` modes; exported 29,673 B PNG artifact via `designer.doc.export_artifact`, retrieved exact bytes + SHA-256 via `ogs fetch`, decoded `720×420` RGBA PNG with `sharp`, and confirmed stale ID returns `not_found`.
