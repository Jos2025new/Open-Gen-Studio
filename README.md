# Open Gen Studio

> **Language:** **English** · [Español](README.es.md)

[![Version](https://img.shields.io/badge/version-v0.6.0+-111827?style=flat-square)](CHANGELOG.md)
[![License](https://img.shields.io/badge/license-Apache--2.0-2563eb?style=flat-square)](LICENSE)
[![Desktop](https://img.shields.io/badge/desktop-Windows%20%26%20Linux-16a34a?style=flat-square)](#download--install-windows--linux)
[![UI](https://img.shields.io/badge/UI-Desktop%20%26%20Mobile-7c3aed?style=flat-square)](#mobile--tablet-experience)

**Stop tool-hopping. Create, direct, and finish in one local-first AI studio.**  
Chat/Agent, visual Nodes, multipage Designer, and PDF Studio in one shared workspace — **start free in 1–2 clicks, run local models, reuse your existing subscriptions, or bring your own API keys**, with explicit cost approval before a single cent is spent.

👉 [**Download for Windows & Linux**](#download--install-windows--linux) · [**Run from source**](#or-run-from-source) · [**What's New**](#whats-new)

---

## Start Free, Use Your Own Subscriptions, or Bring Your Keys

No credit lock-in and no paying twice for AI access you already have:

- **Start free in 1–2 clicks:** connect **OpenRouter Free** with one-click guided sign-in or plug in **NVIDIA NIM** to start creating immediately with zero upfront spend.
- **Reuse your own subscriptions:** connect your existing **Claude**, **Codex**, or **Antigravity** accounts directly from Settings instead of buying another opaque credit bucket.
- **Run locally or bring your own keys (BYOK):** connect local OpenAI-compatible servers (**Ollama**, **LM Studio**, **vLLM**) on your machine, or use your own keys from **OpenRouter**, **fal.ai**, **NanoGPT**, and **Atlas Cloud** — with one-click environment key detection.
- **Human-in-the-loop cost control:** every paid step shows an exact estimate and waits for your explicit approval before running.

---

## Your Projects & Documents, Ready to Continue

Keep your entire creative workflow in one place instead of scattering files across five apps:

- **Organize by Projects:** group sessions, generated assets, Library items, and source documents under dedicated projects.
- **Import your documents and keep going:** bring in **PDF, DOCX, Markdown, TXT, and SVG** files, inspect or edit them, open PDFs as editable pages in Designer, or pass them straight into Chat and Node workflows without losing context.
- **Side-by-side Studio Board:** switch smoothly between `Chat`, `Generations`, `Nodes`, and `Designer` inside the same session — your assets, characters, and brand kits travel with you automatically.

---

## Four Integrated Creative Engines

### 1. Agentic Production & MCP (`Studio / Chat`)
Turn plain-language ideas into complete creative deliverables and connect your own tools:
- **End-to-end production pipelines:** product photoshoots, vertical UGC & short-form videos, storyboards, chained shot sequences, multi-scene stories with character continuity, architectural walkthroughs & tours, character sheets, and layered posters.
- **Directed multimodal editing:** relight scenes, change camera angles, replace backgrounds, inpaint or remove objects, animate stills, continue or extend video shots, join clips with background music, generate expressive voiceovers (*Delivery* tone control), sound effects, and audio transcription.
- **Built-in MCP support:** connect external or local **Model Context Protocol (MCP)** servers so the agent can use your own tools, with explicit consent per server and per tool call.
- **Character & brand consistency:** save characters, products, locations, or brand kits in **Library** and invoke them with `@Name` across every step.

### 2. Visual Node Workflows (`Nodes`)
Wire image, video, audio, and 3D models together into repeatable, non-destructive visual pipelines:
- **Step-by-step non-destructive iteration:** swap models, tweak parameters, branch variations, or re-run a single node without redoing the entire graph.
- **Built for scale:** nested groups, multi-select, quick link cutting, parallel agent threads, and persistent canvas zoom and position.

### 3. Multipage Layer Designer & Editorial Typography (`Designer`)
Retouch, lay out, and finish assets by hand without leaving your session:
- **Raster, vector & rich text editing:** brushes & pencils, Bézier pen, boolean operations, clipping masks, Knife, Shape Builder, **selection-level rich formatting** (`B/I/U/S` and color per range), headings (`H1–H6`), lists, clickable checklists, links, and a navigable **`Outline`** panel.
- **Illustrator-style justification & paragraph controls:** 7 alignment modes (including left/center/right/full justification), word/letter spacing and glyph scaling limits, and paragraph indents/spacing in points — consistent across canvas, SVG, and PDF export.
- **Parametric Type Studio & QR/Barcode Studio (`Tools` hub):** draw, trace from images, or remix `.ttf`/`.otf` fonts with live global axes and `.otf` export, and generate re-editable vector QR (ISO/IEC 18004, GS1 Digital Link) and 1D barcodes (`Code 128`, `EAN-13`, `UPC-A`, `Code 39`, `ITF-14`) alongside **AI Tools** in the right-panel `Tools` hub.
- **Multipage layout, color & print export:** infinite pages with proportional content scaling, multi-layout page arrangement, page-based layer grouping, reusable vector element library, non-destructive photo Develop & FX layers, ICC color profiles, Trash recovery, and export to PNG, JPG, WebP, SVG, searchable/interactive PDF, and **multipage PDF/X-4**.
- **Optional GPU acceleration (`Auto / GPU / CPU`):** put your desktop's dedicated GPU to work on Windows and Linux for smoother layer compositing, blends, and FX.

### 4. Local PDF Studio (`PDF Studio`)
Work with PDFs directly inside your workspace without uploading files to third-party web tools:
- **Built-in viewer & inspector:** inspect pages, extract reading-order text, browse outlines/bookmarks, and detect document sections locally.
- **Lossless (no recompression) operations:** split by sections or page ranges, merge documents, reorder/rotate/duplicate/remove pages, apply vector stamps, edit metadata, and generate a Table of Contents (TOC).
- **Editable round-trip & searchable export:** open PDF pages directly as editable layers in Designer, and export multipage **searchable PDFs with embedded TrueType fonts**.

---

## Download & Install (Windows & Linux)

No Node.js or terminal required:

1. Go to [**GitHub Releases**](https://github.com/Jos2025new/Open-Gen-Studio/releases/latest).
2. Download the installer for your OS:
   - **Windows:** `.exe` (NSIS installer) or `.msi` *(if Windows SmartScreen shows an unsigned open-source warning, click **More info → Run anyway**)*.
   - **Linux:** `.AppImage` (portable — mark as executable) or `.deb` (Ubuntu / Debian).
3. Launch **Open Gen Studio**, open **Settings**, and connect a free provider, your existing subscription, a local model, or an API key.

### Or run from source

```bash
npm install
npm run dev
```

1. Open <http://localhost:5173>.
2. In **Settings** (gear icon), pick a free provider, local gateway, subscription, or API key.
3. Describe what you want to create and press **Enter**.

Requires Node.js 22. To build desktop installers locally (Tauri v2, requires Rust): `npm run desktop:prepare && npm run desktop:build`.

---

## Mobile & Tablet Experience

Designed to work cleanly on phones (`≤ 767 px`) and tablets without stripping away tools:

- **Unified bottom navigation:** **`Studio | Create | Library`** bar with `Chat | Board` tabs inside Studio.
- **Single-row floating Designer topbar:** translucent capsules maximizing canvas space with integrated zoom and quick menu.
- **Customizable Toolbox + built-in `Create` / `Chat`:** pin and reorder tools via `⋮` and switch between bar and side layouts.
- **Free-drag bottom sheets & 2-column frosted-glass `Layers`:** smooth height dragging, quick fold, and a true-canvas `Color Picker` that lets you judge colors against your real artwork.

---

## Agent Modes & Cost Control

Choose your mode next to the prompt box. It controls how much the agent asks — never how much it spends without your permission.

| Mode | How it works | Best for |
| --- | --- | --- |
| **Auto** | Decides for you. Only asks when something of yours is missing (product photo, character, copy). Confirms the model once per session. | Everyday production. |
| **Guided** | Always asks brief clarifying questions and proposes creative directions before building the plan. | Fine-grained creative direction. |
| **Direct** | No questions: runs directly with the models chosen in the picker. You only approve the plan. | When you already know the exact setup. |

```text
Your prompt
  → questions (only if something of yours is missing)
  → settings card (model, resolution, duration, format)
  → plan with exact cost estimate
  → you approve
  → results
```

**Money is never spent automatically.** Every paid plan waits for your approval, even in Auto mode. You can set a spending limit in Settings, and if any step's price increases before dispatch, the app pauses and asks again.

---

## Voice, Sound Effects & Music

From the **Audio** mode in the composer, or by asking the agent:

- **Voice (TTS):** write the exact script, pick a voice, and guide the tone in **Delivery** (*"warm, unhurried"*). Supports **Gemini 3.8 Flash TTS**, GPT-4o mini TTS, ElevenLabs v4, and MiniMax Speech 2.8.
- **Sound effects:** describe the sound (*"soft ocean waves on shore"*) powered by **ElevenLabs Sound Effects v2** (safely budgeted up to 22 s).
- **Music:** powered by MiniMax on Atlas Cloud, with local WAV trimming and video+music joining.

---

## Built-in Tools, Production Flows & Shortcuts

<details>
<summary><strong>Built-in Tools &amp; Editing Operations (23 tools — local tools are always free)</strong></summary>

<!-- tools:start -->
| Tool | From → to | What it does |
| --- | --- | --- |
| Relight | image → image | Changes lighting while preserving the subject. |
| Change angle | image → image | Renders the same scene from another camera angle: front, profile, top-down… |
| Upscale | image → image | Higher resolution and finer detail (×2 or ×4). |
| Remove background | image → image | Cuts out the subject onto a transparent background. |
| Reframe | image → image | Extends the scene to another aspect ratio: vertical, square, or widescreen. |
| Reference sheet | image → image | Character or object reference sheet (views, expressions, outfits) for consistency. |
| Variations | image → image | Alternate versions keeping the same subject and style. |
| Edit with prompt | image → image | Describe the change and apply it directly to the image. |
| Replace background | image → image | Swaps the background while preserving subject edges and hair. |
| Animate | image → video | Turns a still image into a video clip. |
| Extract frame | video → image · free, local | Saves a video frame as an image. |
| Continue shot | video → video | Generates a new clip starting where the previous one ended. |
| Contact sheet | image → image | Contact sheet showing the same scene from 6 or 9 angles. |
| Grid-split | image → image · free, local | Splits a grid image into individual assets. |
| Join clips | video → video · free, local | Joins clips into one video, with optional background music. |
| Upscale video | video → video | Higher resolution and detail for a video clip. |
| Edit video by prompt | video → video | Describe a change and apply it across the clip. |
| Extend video | video → video | Extends a clip with new action. |
| Edit region | image → image | Paint a mask and edit only that region. |
| Remove object | image → image | Paint an object to remove it and fill the background. |
| Create Kling voice | audio → text | Creates a reusable voice from 5–30 s of clean speech. |
| Transcribe | audio → text | Converts a voice recording into text. |
| Filters & effects | image → image · free, local | Applies filters (brightness, saturation, blur…) or effects (glow, shadow, flare); editable FX layers in Designer. |
<!-- tools:end -->

</details>

<details>
<summary><strong>Ready-to-Run Production Flows (13 multi-step workflows)</strong></summary>

<!-- flows:start -->
| Flow | What it produces |
| --- | --- |
| Image → Video | Designs the keyframe image and animates it. |
| Product photoshoot | Hero, in-use, detail, and feature shots — or a specific format (packshot, banner, carousel, ads, try-on, CGI). |
| Character sheet | Multiple character views, individual or combined on one sheet. |
| Storyboard | Sequential frames that tell a story, as many as needed. |
| Social format set | Adapts one visual cleanly to 1:1, 4:5, and 9:16. |
| UGC video | Creator-style vertical video: review, unboxing, try-on, or tutorial. |
| Shot sequence | Keyframe image, opening clip, and seamless continuation. |
| Story / series | Short story or episode with a consistent character, joined into one video. |
| Archviz render | Architectural renders: hero view or multi-angle set of the same building. |
| Archviz walkthrough | Turns an architectural render into a camera walkthrough. |
| Archviz tour | Complete property tour: one clip per view, joined with optional music. |
| Sketch to render | From sketch, model, or floor plan to photorealistic render respecting the layout. |
| Poster layout | Layered poster with editable background, headline, and accents. |
<!-- flows:end -->

</details>

<details>
<summary><strong>Keyboard Shortcuts (also in Settings → Shortcuts)</strong></summary>

Press `Ctrl` + `+` / `-` / `0` outside the Designer canvas to scale interface text size.

<!-- shortcuts:start -->
**Testing**

| Keys | Action |
| --- | --- |
| Mod + Alt + P | Start or stop a performance trace (logs/trace-…jsonl) |

**Everywhere**

| Keys | Action |
| --- | --- |
| Mod + K | Open the command palette |

**Prompt and chat**

| Keys | Action |
| --- | --- |
| Enter | Send or generate |
| Shift + Enter | New line |

**Viewer**

| Keys | Action |
| --- | --- |
| ← → | Previous / next result |
| Esc | Close |

**Nodes**

| Keys | Action |
| --- | --- |
| Mod + Z | Undo |
| Mod + Y | Redo (also Mod + Shift + Z) |
| Mod + C / X / V | Copy, cut, paste nodes (paste also takes images) |
| X | Cut connections: drag across links (X or Escape leaves) |
| Mod + G | Group the selected nodes |
| Mod + Shift + G | Ungroup |
| Delete or Backspace | Delete the selection |

**Designer**

| Keys | Action |
| --- | --- |
| Mod + S | Save state and pending layer pixels now |
| Mod + Shift + E | Open Export (Designer and the Designer board in Studio) |
| V | Edit |
| H | Pan |
| Z | Zoom |
| M | Select pixels |
| I | Eyedropper |
| B | Brush |
| G | Fill |
| U | Gradient |
| P | Bezier pen |
| E | Eraser |
| R | Rectangle |
| O | Ellipse |
| L | Line |
| T | Text |
| K | Ruler |
| Space (hold) | Pan |
| Drag up / down (Zoom) | Zoom in / out smoothly (click zooms in, Alt-click zooms out) |
| X / D | Swap the primary and secondary color / reset them to white and black |
| Alt-click or Ctrl+Shift-click (color tools) | Pick a color from the canvas (Lineart: Ctrl+Shift only); the Eyedropper picks with a plain click, Shift-click for the secondary color |
| Ctrl-click (Fill) | Fill with the secondary color; Shift-click flips Connected / All similar for that click |
| [ / ] | Smaller / larger Brush or Eraser (on a Spanish keyboard: AltGr + [ / ]) |
| Ctrl + = / - / 0 | Zoom in / out / fit the page |
| M (in Select) | Next selection shape: rectangle, ellipse, lasso, polygon, magic wand |
| Shift-click (Brush, Eraser) | Straight line from where the last stroke on this layer ended |
| Shift (while moving) | Lock the move to one axis |
| Shift / Alt (selection) | Held at the press they set the Mode: Shift adds, Alt subtracts, Shift+Alt intersects. Pressed while dragging: Shift square or circle, Alt from the centre |
| Alt (scaling) | Scale from the center, without snapping |
| Enter / Esc / Backspace (polygon selection) | Close the polygon / throw it away / remove the last point |
| Ctrl+A / Ctrl+Shift+A or Esc | Select all pixels / deselect |
| Ctrl+D | Duplicate the picked shapes (again: repeats the move of the last copy); none picked: the active layer |
| Ctrl+Shift+V | Paste the copied shapes in place |
| Ctrl+Alt+V | Paste all the copied properties on the picked shapes |
| Ctrl+Shift+I | Invert the selection |
| Ctrl+J | Selected pixels to a new layer |
| Ctrl+G | Group the picked shapes (from several layers: they gather in the topmost one's layer), or the selected layers into a folder |
| Ctrl+Shift+G | Ungroup the picked shapes |
| Home / Page Up / Page Down / End | Selection to front / forward / backward / to back (objects inside their layer; layers in Layer mode) |
| Shift+R | Show or hide rulers |
| N | Toggle floating Transform panel |
| C | Toggle Live crop on the canvas |
| \ | Toggle Before / After compare on a developed photo layer |
| Shift+M | Shape Builder: drag across regions of the picked shapes (any layers; none picked = the active layer) to merge them; Shift-click adds a shape, a box on empty space picks; Delete mode or Alt removes, Esc cancels |
| Shift+K | Knife: drag a line across objects to cut them (picked ones, else the active layer); Shift = straight line; Cut the document in its settings splits the page |
| Ctrl+7 / Ctrl+Alt+7 | Make a clipping mask of the picked shapes (the top one clips) / release it |
| Ctrl+Alt+U / S / I / E | Union, Subtract, Intersect, Exclude the picked shapes (on macOS the browser takes Cmd+Alt+I/U for DevTools: use the buttons) |
| Delete (with a selection) | Erase the selected pixels |
| Mod + Z | Undo |
| Mod + Shift + Z | Redo |
| Delete | Delete the active layer |
| Mod + C / V | Copy shapes (as SVG text) or a layer's pixels; paste images, or SVG from any app as shapes |
| Alt (while moving) | Move without snapping |
| Alt + drag (Lineart) | Bend a stroke |
| Double-click (Edit) | Edit a shape's handles or a path's nodes; Esc to finish |
| Shift-click / Shift-drag (nodes) | Toggle a node / add nodes with a marquee; Ctrl-drag selects outside; Ctrl+Shift-drag removes inside |
| Mod+A (nodes) | Select every path node |
| Arrow keys (nodes) | Move selected nodes 2 document px; Shift: 20 px; Alt: 1 screen px |
| 1 / 2 / 3 (nodes) | Select by node, segment or face (Move and Lasso) |
| Esc (nodes) | Clear selected nodes; Esc again finishes editing |
| Ctrl + drag a corner handle | Both corner radii together |
| Shift+C / Shift+S / Shift+Y (nodes) | Cusp, smooth or symmetric node |
| Shift+L / Shift+U (nodes) | Segments between selected nodes to line / curve |
| Shift+J / Alt+J (nodes) | Join selected ends or weld adjacent nodes / join ends with a segment |
| Shift+B (nodes) | Break the path at the selected nodes |
| Delete / Ctrl+Delete (nodes) | Delete selected nodes keeping the shape / joining straight |

**Sketch**

| Keys | Action |
| --- | --- |
| Mod + Z | Undo |
| Mod + Shift + Z | Redo |
| Esc | Close |
<!-- shortcuts:end -->

</details>

---

## Local-First Storage, Privacy & Security

Your studio runs locally on your machine. Both the desktop app and `npm run dev` keep a local disk copy in **`data/`**:

- `data/ogs.sqlite` (new setups) or `data/store-v2/` (per-session JSON): sessions, projects, settings, history, and Library. **API keys are never stored in session state** — they live in the OS keyring (`secret-tool` on Linux; fallback `data/keys.json` with mode `600`).
- `data/asset/`: your generated images, videos, audio, and 3D assets as regular files.
- `data/raster/`: Designer raster layers.

You can back up everything at any time from **Settings → Download all as ZIP** (exported without API keys). Automatic backups and save-guards reject any write that would unexpectedly drop existing sessions.

### Security architecture
- **Keys stay out of browser state:** provider requests go through a local proxy with a strict host allowlist, OpenRouter Free uses OAuth PKCE, and local gateways are restricted to loopback addresses only.
- **MCP with per-call protection:** HTTP/SSE and local `stdio` MCP servers follow the `2026-07-28` protocol with explicit user consent on install/connect/tool changes and per-call anti-rug-pull verification before executing external tools.
- **Local loopback isolation:** other websites cannot read or erase your data, and even with `--host` no other device on your network can touch them — the local store only responds to your own computer.
- Full security model and test evidence: [docs/seguridad.md](docs/seguridad.md).

---

## What's New

- **Free Providers, Local Gateways & Your Own Subscriptions:** one-click OpenRouter Free, NVIDIA NIM, local OpenAI-compatible gateways (Ollama, LM Studio, vLLM), host subscriptions (`Claude`, `Codex`, `Antigravity`), and automatic environment key detection.
- **Built-in MCP Support:** connect HTTP/SSE and local `stdio` MCP servers with granular tool consent and full agent integration.
- **Local PDF Studio:** viewer/inspector, lossless split/merge/organize/stamp/TOC/metadata, editable import into Designer, and searchable PDF export with embedded TrueType fonts.
- **Illustrator-Style Justification, Paragraph Controls & Selection-Level Rich Text:** 7 alignment modes, `Justification…` popover, `Paragraph (pt)` indents/spacing, selection-range `B/I/U/S` formatting, proportional `Scale content`, `Arrange pages`, and `Group by page`.
- **Projects, Documents, Studio Board & Optional GPU:** project organization, `PDF/DOCX/MD/TXT/SVG` document import, side-by-side whiteboard Studio Board, and optional desktop GPU acceleration (`Auto / GPU / CPU`).

See the full release history in [**CHANGELOG.md**](CHANGELOG.md).

---

## For Developers

```bash
npm run dev:sandbox   # Isolated sandbox on http://localhost:5183 (.sandbox/data)
npm test              # All 22 safeguard checks + full Vitest suite
npm run typecheck     # TypeScript check
npm run build         # Production frontend build
```

- [**Code map**](docs/map.md) · [**CHANGELOG**](CHANGELOG.md) · [**Documentation**](docs/README.md) · [**AGENTS.md**](AGENTS.md)

Built with React 19, Vite, TypeScript, Tauri v2 (Rust), Zustand, `@xyflow/react`, `pdf-lib`, `pdfjs-dist`, IndexedDB, SQLite, Zod, and Vitest.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Samuel. See [`NOTICE`](NOTICE).
