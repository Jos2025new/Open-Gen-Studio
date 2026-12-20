# Open Gen Studio

> **Language:** **English** · [Español](README.es.md)

[![Version](https://img.shields.io/badge/version-v0.6.0-111827?style=flat-square)](CHANGELOG.md)
[![License](https://img.shields.io/badge/license-Apache--2.0-2563eb?style=flat-square)](LICENSE)
[![Desktop](https://img.shields.io/badge/desktop-Windows%20%26%20Linux%20(Tauri)-16a34a?style=flat-square)](#download--install-windows--linux)
[![UI](https://img.shields.io/badge/UI-Desktop%20%26%20Mobile-7c3aed?style=flat-square)](#mobile--tablet-experience)

**Stop tool-hopping. Go beyond one-shot prompts.**  
Open Gen Studio is a **local-first, open-source multimodal AI creative studio (BYOK)** that brings together three full creative engines in one shared session: **agentic end-to-end production**, **node-based visual AI pipelines**, and a **multipage layer Designer** — built for Windows, Linux, tablet, and mobile.

Generate, direct, and edit **images, video, voice, sound effects, music, and 3D** using your own API keys from **OpenRouter, fal.ai, NanoGPT, and Atlas Cloud** — with no closed subscriptions, no opaque credit buckets, and **human-in-the-loop cost approval** before a single cent is spent. No keys yet? It starts right away with built-in free demo models.

---

## Three Integrated Creative Engines

The app is organized around three consistent pillars across desktop and mobile (**`Studio`**, **`Create`**, and **`Library`**). Inside every session, you move freely between **three workspaces** that share your gallery, characters, brand kits, and context without regenerating anything:

### 1. Agentic Production & Directed Editing (`Studio` / `Chat`)
Turn plain-language ideas into complete creative deliverables instead of isolated prompts:
- **End-to-end production pipelines:** product photoshoots, vertical UGC & short-form videos, storyboards, chained shot sequences, multi-scene stories/series with character continuity, architectural walkthroughs & tours, character sheets, and layered posters.
- **Directed multimodal editing:** relight scenes, change camera angles, replace backgrounds, inpaint or remove objects, animate stills, continue or extend video shots, edit clips by prompt, join clips with background music, generate expressive voiceovers (*Delivery* tone control), sound effects, and audio transcription.
- **Character & brand consistency + strict budget gates:** save characters, products, locations, or brand kits in your Library and invoke them with `@Name` at every step. The agent proposes a full plan with exact pricing and **never executes a paid step without your explicit approval**.

### 2. Visual Canvas & Node-Based AI Workflows (`Node` & `Omnicanvas`)
Wire models and editing tools together into repeatable, non-destructive visual pipelines:
- **Multi-model node graphs:** connect image, video, audio, and 3D generation nodes with editing steps, references, and variations on an infinite canvas.
- **Step-by-step non-destructive iteration:** every node keeps its own settings and outputs — swap models, tweak parameters, branch variations, or re-run a single step without redoing the entire graph.
- **Built for scale:** nested groups, multi-select, quick link cutting, parallel agent threads, and persistent canvas position and zoom across reloads.

### 3. Direct Editing & Professional Finishing (`Designer`)
Retouch, lay out, and finish assets by hand without leaving your session:
- **Multipage raster, vector & Rich Text editing:** brushes & pencils, Bézier pen, boolean operations, clipping masks, Knife, Shape Builder, **Rich Text** (`H1–H6`, `B/I/U/S`, lists, live Auto-Markdown, clickable checklists, links), and a navigable **`Outline`** panel.
- **Layout, color & print-ready export:** infinite pages, **`Frames & Layouts`**, **`Elements`** 2×2 library (shapes, flowcharts, diagrams, arrows, `.svg`/`.json` import), non-destructive viewport display modes (`Wireframe`, `FX`, `Overlays`, `Ruler`), non-destructive photo Develop, **FX** layers, ICC color profiles, Trash recovery, and export to PNG, JPG, SVG, **interactive PDF** (links & Unicode bookmarks), and **multipage PDF/X-4**.

Ask the agent to move work across spaces at any time (*"send this to nodes"*, *"open in Designer"*, *"back to chat"*): your assets, references, and session state travel with you.

---

## Download & Install (Windows & Linux)

No Node.js or terminal required:

1. Go to [**GitHub Releases**](https://github.com/Jos2025new/Open-Gen-Studio/releases/latest).
2. Download the installer for your OS:
   - **Windows:** `.exe` (NSIS installer) or `.msi` *(if Windows SmartScreen shows an unsigned open-source warning, click **More info → Run anyway**)*.
   - **Linux:** `.AppImage` (portable — mark as executable) or `.deb` (Ubuntu / Debian).
3. Launch **Open Gen Studio**, open **Settings**, and paste your API key — or start free with the built-in demo models.

### Or run from source

```bash
npm install
npm run dev
```

1. Open <http://localhost:5173>.
2. In **Settings** (gear icon), add at least one provider API key.
3. Describe what you want to create and press **Enter**.

Requires Node.js 22. To build desktop installers locally (Tauri v2, requires Rust): `npm run desktop:prepare && npm run desktop:build`.

---

## Mobile & Tablet Experience

Designed to work cleanly on phones (`≤ 767 px`) and tablets without stripping away tools:

- **Unified bottom navigation:** **`Studio | Create | Library`** bar with direct access and `Chat | Board` tabs inside Studio.
- **Single-row floating Designer topbar:** translucent capsules (`← 📄 | Designs` on the left; `Undo/Redo`, contextual snap/stabilizer, `Viewport %` with integrated zoom, and `☰` menu on the right) maximizing canvas area.
- **Customizable Toolbox + built-in `Create` / `Chat`:** pin and reorder tools via `⋮`, switch between horizontal bar and side layouts, and open `Create` or `Chat` directly from the canvas.
- **Free-drag bottom sheets & 2-column frosted-glass `Layers`:** `MobileBottomSheet` with free height dragging, quick fold (`×`) keeping the floating `Panels` bar visible, and a 2-column frosted-glass `Layers` sheet with compact `+ Add`, `Merge down`, and `Group/Ungroup`.
- **True-canvas `Color Picker` & native bottom sheets:** transparent backdrop so you judge colors against the real canvas, vertical `H/S/L/A` numeric fields beside each slider, and touch-friendly bottom sheets across popovers.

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

## Built-in Tools & Editing Operations

Run any of these on an image, video, or audio result by prompt or from the result menu. Local (`gratis, local`) operations never call a paid provider.

<!-- tools:start -->
| Herramienta | De → a | Qué hace |
| --- | --- | --- |
| Relight | imagen → imagen | Cambia la luz y conserva el sujeto. |
| Change angle | imagen → imagen | La misma escena vista desde otra cámara: de frente, de perfil, desde arriba… |
| Upscale | imagen → imagen | Más resolución y más detalle (×2 o ×4). |
| Remove background | imagen → imagen | Recorta el sujeto sobre fondo transparente. |
| Reframe | imagen → imagen | Amplía la escena a otro formato: vertical, cuadrado, panorámico. |
| Reference sheet | imagen → imagen | Hoja de referencia de un personaje u objeto (vistas, expresiones o vestuario) para mantenerlo igual después. |
| Variations | imagen → imagen | Otras versiones con el mismo sujeto y estilo. |
| Edit with prompt | imagen → imagen | Describe el cambio y se aplica a la imagen. |
| Replace background | imagen → imagen | Cambia el fondo y conserva al sujeto, sus bordes y su pelo. |
| Animate | imagen → vídeo | Convierte la imagen en un vídeo. |
| Extract frame | vídeo → imagen · gratis, local | Guarda un fotograma del vídeo como imagen. |
| Continue shot | vídeo → vídeo | Un clip nuevo que arranca donde terminó el anterior. |
| Contact sheet | imagen → imagen | Hoja de contacto: la misma escena desde 9 o 6 ángulos. |
| Grid-split | imagen → imagen · gratis, local | Corta una imagen en cuadrícula en imágenes sueltas. |
| Join clips | vídeo → vídeo · gratis, local | Une clips en un solo vídeo, con música de fondo si quieres. |
| Upscale video | vídeo → vídeo | Más resolución y detalle para un clip. |
| Edit video by prompt | vídeo → vídeo | Describe un cambio y se aplica a todo el clip. |
| Extend video | vídeo → vídeo | Alarga el clip con acción nueva. |
| Edit region | imagen → imagen | Pinta una zona y cambia solo esa parte. |
| Remove object | imagen → imagen | Pinta un objeto y desaparece; el fondo se rellena. |
| Create Kling voice | audio → texto | Crea una voz reutilizable a partir de 5–30 s de habla limpia. |
| Transcribe | audio → texto | Convierte una grabación de voz en texto. |
| Filters & effects | imagen → imagen · gratis, local | Un filtro (brillo, saturación, tono, blanco y negro, desenfoque…) o un efecto (glow, sombra, destello) en una imagen nueva; en el Designer son capas FX editables. |
<!-- tools:end -->

## Ready-to-Run Production Flows

Complete multi-step workflows the agent orchestrates automatically. Ask in plain language (*"make a walkthrough of this house"*) or pick them from the composer.

<!-- flows:start -->
| Flujo | Qué produce |
| --- | --- |
| Image → Video | Diseña la imagen clave y después la anima. |
| Product photoshoot | Sesión de producto: principal, en uso, detalle y características; o un formato concreto (packshot, banner, carrusel, anuncios, try-on, CGI). |
| Character sheet | Vistas de un personaje, sueltas o en una hoja. |
| Storyboard | Viñetas que cuentan una historia, tantas como necesite. |
| Social format set | Una imagen adaptada a 1:1, 4:5 y 9:16. |
| UGC video | Vídeo vertical estilo creador: reseña, unboxing, prueba o tutorial. |
| Shot sequence | Imagen clave, un primer clip y su continuación. |
| Story / series | Una historia corta o un episodio con un personaje que se repite, unido en un vídeo. |
| Archviz render | Renders de arquitectura: una vista principal o varias del mismo edificio. |
| Archviz walkthrough | Un render convertido en recorrido de cámara. |
| Archviz tour | Tour completo de una propiedad: un clip por vista, unidos con música opcional. |
| Sketch to render | De boceto, maqueta o plano a render fotorrealista que respeta el diseño. |
| Poster layout | Póster por capas: fondo, titular y acentos editables. |
<!-- flows:end -->

## Voice, Sound Effects & Music

From the **Audio** mode in the composer, or by asking the agent:

- **Voice (TTS):** write the exact script, pick a voice, and guide the tone in **Delivery** (*"warm, unhurried"*). Supports **Gemini 3.8 Flash TTS**, GPT-4o mini TTS, ElevenLabs v4, and MiniMax Speech 2.8.
- **Sound effects:** describe the sound (*"soft ocean waves on shore"*) powered by **ElevenLabs Sound Effects v2** (budgeted safely up to its 22 s maximum).
- **Music:** powered by MiniMax on Atlas Cloud, with local WAV trimming and video+music joining.

## Consistent Characters, Products & Brand Kits

Save any character, product, location, or brand kit in **Library** and reference it with `@Name` in any session. The app attaches its reference automatically to every step that mentions it so identity stays consistent across shots.

---

## Keyboard Shortcuts

Also available in **Settings → Shortcuts** (and press `Ctrl` + `+` / `-` / `0` outside the Designer canvas to scale interface text size).

<!-- shortcuts:start -->
**Testing**

| Teclas | Acción |
| --- | --- |
| Mod + Alt + P | Start or stop a performance trace (logs/trace-…jsonl) |

**Everywhere**

| Teclas | Acción |
| --- | --- |
| Mod + K | Open the command palette |

**Prompt and chat**

| Teclas | Acción |
| --- | --- |
| Enter | Send or generate |
| Shift + Enter | New line |

**Viewer**

| Teclas | Acción |
| --- | --- |
| ← → | Previous / next result |
| Esc | Close |

**Nodes**

| Teclas | Acción |
| --- | --- |
| Mod + Z | Undo |
| Mod + Y | Redo (also Mod + Shift + Z) |
| Mod + C / X / V | Copy, cut, paste nodes (paste also takes images) |
| X | Cut connections: drag across links (X or Escape leaves) |
| Mod + G | Group the selected nodes |
| Mod + Shift + G | Ungroup |
| Delete or Backspace | Delete the selection |

**Designer**

| Teclas | Acción |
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

| Teclas | Acción |
| --- | --- |
| Mod + Z | Undo |
| Mod + Shift + Z | Redo |
| Esc | Close |
<!-- shortcuts:end -->

---

## Local-First Storage & Privacy

Your app runs locally on your machine. Both the desktop app and `npm run dev` keep a local disk copy in **`data/`**:

- `data/ogs.sqlite` (new setups) or `data/store-v2/` (per-session JSON): sessions, settings, history, and Library. **API keys are never stored in session state** — they live in the OS keyring (`secret-tool` on Linux; fallback `data/keys.json` with mode `600`).
- `data/asset/`: your generated images, videos, audio, and 3D assets as regular files.
- `data/raster/`: Designer raster layers.

You can back up everything at any time from **Settings → Download all as ZIP** (exported without API keys). Automatic backups and save-guards reject any write that would unexpectedly drop existing sessions.

### Security in short

- **API keys stay out of the browser state:** provider requests go through a local proxy with a strict host allowlist.
- **Local loopback isolation:** other websites cannot read or erase your data, and even with `--host` no other device on your network can touch them — the local store only responds to your own computer.
- Full security model and test evidence: [docs/seguridad.md](docs/seguridad.md).

---

## What's New in v0.6.0

- **Rich Text, `Outline`, and interactive PDF:** `H1–H6`, `B/I/U/S`, lists, live Auto-Markdown, clickable checklists, heading navigation, and PDF export with links and Unicode bookmarks.
- **Redesigned mobile & desktop UX:** unified `Studio | Create | Library` navigation, centered & resizable Settings dialog, resizable Sidebar (+8 % default width), `Ctrl` + `+`/`-`/`0` text scaling, onboarding Welcome guide, free-drag `MobileBottomSheet`, and 2-column frosted-glass `Layers`.
- **Desktop installers (Tauri v2):** standalone local server with Windows (`.exe` / `.msi`) and Linux (`.AppImage` / `.deb`) builds.
- **Faster, deeper Designer:** non-destructive viewport modes (`Wireframe`/`FX`/`Overlays`), `Elements` 2×2 with diagrams & SVG/JSON import, `Frames & Layouts`, infinite pages, Trash, multipage PDF/X-4, `Path2D` scene cache, and Web Worker disk commits.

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

Built with React 19, Vite, TypeScript, Tauri v2 (Rust), Zustand, `@xyflow/react`, IndexedDB, SQLite, Zod, and Vitest.

## License

[Apache License 2.0](LICENSE). Copyright 2026 Samuel. See [`NOTICE`](NOTICE).
