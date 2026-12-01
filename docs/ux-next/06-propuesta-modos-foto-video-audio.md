# 06 — Propuesta de Modos Multimodales (Foto · Video · Audio) y Cohesión Transversal

> **Arquitectura UX/Producto:** Expansión de Open Gen Studio (OGS) hacia **Editor de Fotos**, **Editor de Video** y **Editor de Audio** sobre el mismo núcleo (`Float32/ICC`, `ops.ts`, `ADR 0030`, `ADR 0031`), cumpliendo **cohesivo, no fusionado**, **identidad propia** ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)) y **cero texto de relleno**.
>
> **Prototipo interactivo:** [prototipo-personas-multimodal.html](mockups/prototipo-personas-multimodal.html) (conmutación en vivo entre 4 Personas, Curva 2D + Histograma RGB, cortinilla Antes/Después, DoP Camera + `Escenas ↔ Pistas` y Onda + `Beat Sync` + 3 carriles).
>
> **Base cruzada:** [02-benchmark-ia-y-modulares.md](02-benchmark-ia-y-modulares.md), [03-benchmark-suites-pro-y-tactil.md](03-benchmark-suites-pro-y-tactil.md), [04-principios-transversales-y-multidispositivo.md](04-principios-transversales-y-multidispositivo.md), [catalogo-voz-y-efectos.md](../catalogo-voz-y-efectos.md) y [video-quality.md](../video-quality.md).

---

## 1. Arquitectura «Cohesiva, No Fusionada» (`Design · Photo · Video · Audio`)

OGS ya dispone de compositor lineal `Float32`, gestión ICC LittleCMS WASM, revelado `RAW/EXR`, 23 operaciones en [ops.ts](../../src/engine/ops.ts), grafos de vídeo/audio en `nodecore` y catálogo aprobado de voz/SFX en [nanogptAudio.ts](../../src/engine/providers/nanogptAudio.ts), pero hoy obliga a saltar entre vistas inconexas.

Para evitar tanto el **monolito intimidante** (pistas de audio junto a plumas vectoriales) como los **silos fragmentados** (exportar/reimportar entre programas), OGS adopta **4 Lentes/Personas** sobre un único documento y almacén de activos:

```mermaid
flowchart TB
    subgraph Shell["Núcleo Compartido OGS (Invariante en las 4 Personas)"]
        TB["TopBar Plana · Selector 1-clic (Design | Photo | Video | Audio) · Undo/Redo · Save"]
        CTX["Contextual Action Strip (3–5 verbos en objeto · ADR 0024)"]
        CTRL["InlineControls (ADR 0013) · CostTag + SpendConfirm (ADR 0004) · Dirty-Pin"]
        CMD["Comandos ADR 0030 (Ctrl+K / Agente / CLI) · Guardado Local ADR 0022"]
    end

    subgraph Personas["Lentes Especializadas (Cero conversión de archivo)"]
        D["Design\nVector · Layout · Pintura\nTimeline: 0 px"]
        P["Photo\nFloat32 · RAW/EXR · Curva 2D · IA\nTimeline: 0 px"]
        V["Video\nDoP Camera · First/Last · Escenas↔Pistas\nCajón inferior activo"]
        A["Audio\nVoice·Music·SFX · Onda · Beat Sync · 3 Carriles\nCajón inferior activo"]
    end

    Shell --> Personas
    D -. "Compound Clip vivo (docId)" .-> V
    P -. "Keyframe / Foto (assetId)" .-> V
    A -. "Mezcla 3 carriles / Beats" .-> V
```

### 1.1 Cinco entradas en 1 clic (con retorno seguro `← Volver`)

| Origen | Disparador de 1 clic | Persona destino | Comportamiento y retorno |
|---|---|---|---|
| **`TopBar`** | Segmentado `Design · Photo · Video · Audio` (`Alt+1..4`) | Cualquiera | Conserva `sessionId`, documento/secuencia y cámara sin recargar ni exportar. |
| **`Home`** | Tarjetas (`Diseñar`, `Editar foto`, `Video`, `Audio`) | Según tarjeta | Abre plantilla limpia o última sesión del medio; conserva `← Volver`. |
| **`Library`** | Acción sobre activo o lote (`Editar foto`, `Lote N fotos`, `Video`, `Audio`) | `Photo` / `Video` / `Audio` | Referencia directa por `assetId` sin duplicar blobs en disco. |
| **`Studio` / `SpaceBoard`** | Acciones de `card-v-result` (`Editar foto`, `Designer`, `Animar`, `Audio`) | Persona afín | Ejecuta `designer.doc.from_asset` o hidrata `timeline:<seq>` con `← Volver`. |
| **Selección en `Stage`** | Doble clic en activo o `Abrir en <Persona>` en `Contextual Action Strip` | Lente del medio | Enfoque directo sobre esa capa/clip; `Esc` o `Design` restaura encuadre. |

### 1.2 Mecanismo compartido vs. identidad propia y escalabilidad

- **Compartido debajo (aprender 1 = dominar los 4):**
  - **Shell único:** `TopBar` plana, `Sidebar` plegable, `PanelRail` acoplable/flotante (banda Z `41..52`), `ToolDock`, `Contextual Action Strip` y `Conversation` con `@menciones`.
  - **Controles y disciplina:** `InlineControls` ([ADR 0013](../decisions/0013-campos-y-brocha.md)) con *label scrubbing*, **Dirty-Pin** (todo valor alterado muestra marca `2px` `--accent` y resetea con doble clic / `Alt+Clic`), cero frases de relleno, **`Free` / `CostTag` + `SpendConfirm`** ([ADR 0004](../decisions/0004-coste-maximo.md)), guardado local-first ([ADR 0022](../decisions/0022-guardado-local-first-sin-bloqueo.md)) y 1 paso de `Undo` vía [ADR 0030](../decisions/0030-nucleo-de-comandos.md).
- **Identidad propia y presupuesto `0 px / 0 Hz` en estático:**
  - En `Design` y `Photo`, el cajón temporal (`Timeline` / `Waveform`) **no se monta en el DOM (`0 px`)** y mantiene **cero `AudioContext`, cero bucles `requestAnimationFrame` y cero listeners ociosos** (escalabilidad en sesiones largas).
  - Marco tranquilo ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)): estados activos neutros (`--active-bg`/`--active-text`), acento `--accent` reservado a acción primaria, selección en tarjeta, progreso y *Dirty-Pin*, con puntos semánticos discretos `--type-image`, `--type-video` y `--type-audio` ([tokens.css](../../src/styles/tokens.css)).
  - Modularidad bajo `30 KB` ([ADR 0008](../decisions/0008-limite-de-tamano-en-codigo.md)): carga diferida (`React.lazy`) en `src/components/photo/`, `src/components/video/` y `src/components/audio/` sin inflar `Designer.tsx` ni `PanelExtraModules.tsx`.

---

## 2. Modo Editor de Fotos (`Photo` — Motor Lineal Float32, ICC, FX e IA)

### 2.1 Brechas verificadas en el código actual

1. **Revelado restringido a RAW/EXR:** [DevelopPanel.tsx](../../src/components/designer/DevelopPanel.tsx) (`L18`: `if (!s) return null`) y [developTypes.ts](../../src/engine/color/developTypes.ts) (`L11`: `DEVELOP_SOURCE_FORMATS = ['dng', 'raw', 'exr']`) excluyen fotos JPEG/PNG/WebP/16-bit normales de exposición EV, Kelvin y `AgX/ACES`.
2. **Curvas sin lienzo 2D ni histograma:** [fx/defs.ts](../../src/engine/fx/defs.ts) (`L34`, `L71-92`) ya implementa la spline cúbica monótona de Fritsch–Carlson (`toneTable`, `TONE_STEPS = 33`), pero la UI solo expone 3 sliders (`shadows`, `midtones`, `highlights`).
3. **Sin `Crop & Straighten` interactivo** en `Stage`.
4. **Retoque IA fragmentado:** [ops.ts](../../src/engine/ops.ts) ya tiene `remove_object` (`L387`), `edit_region` (`L375`), `remove_bg` (`L167`), `relight` (`L42`), `upscale` (`L156`) y `reframe` (`L178`), pero las acciones de máscara (`viaSketch: true`) viven fuera del flujo fotográfico directo.

### 2.2 Flujo completo (Fotor 1 clic + Camera Raw + Canva/OpenArt en lienzo)

| Módulo de `Photo` | Diseño e interacción exacta | Motor / Coste |
|---|---|---|
| **1. `Crop & Straighten (C)`** | Marco interactivo en `Stage` con asas, proporciones (`Libre, 1:1, 4:5, 3:2, 16:9, 9:16`), guía (`Tercios · Áurea`), rueda de ángulo (`−45°..+45°` con auto-escala sin bordes vacíos) y giro/volteo `90°`. No destructivo (`cropRect`); cierra con `Enter` / `Done` o `Esc`. | Local (`photo.crop.set`) · **`Free`** |
| **2. `1-Tap Auto-Develop` + `Antes \| Después (\)`** | Botón de 1 clic que evalúa percentiles (`P1/P50/P99`) del buffer lineal `Float32` para ajustar EV, altas luces, sombras, contraste y WB neutro, con deslizador `Strength (0–100%)` reversible. Mantener `\` muestra el original; el botón en `TopBar` activa **cortinilla vertical arrastrable** en el `Stage`. | Local (`photo.develop.auto`) · **`Free`** |
| **3. Inspector de Revelado y Color** | Cuatro bloques con **Dirty-Pin**: **(a) Histograma RGB vivo + Curva 2D interactiva** (canales `RGB/R/G/B`, arrastre directo sobre `toneTable` de [fx/defs.ts](../../src/engine/fx/defs.ts), aviso de clipping); **(b) `DevelopLayerFields`** ampliado a cualquier foto `raster` 8/16/32-bit + `dng/raw/exr` (`EV`, `Temp K`, `Tint`, `Highlights`, `Shadows`, `Contrast`, `Standard / AgX / ACES`); **(c) HSL 8 rangos + LUTs** (`src/engine/fx/lut.ts`); **(d) `▾ Pro` Color e Impresión**: `Soft-Proof ICC` (LUT 33³, `designer.view.proof_set`), alerta de gamut y [ColorSpacesPanel.tsx](../../src/components/designer/ColorSpacesPanel.tsx) (Lab / CMYK FOGRA39 / K-only / PDF/X-4). | Local (`developEngine`, `lcmsEngine`, `fx`) · **`Free`** |
| **4. Retoque IA en lienzo** | Con `Heal/Inpaint (J)` o `Mask Brush (B)` pintando sobre el `Stage` emergen **`Remove Object`** (`remove_object`) y **`Generative Fill`** (`edit_region`); sin máscara: **`Remove BG`** (`remove_bg`, entregado como máscara alfa editable), **`Relight`** (`relight`), **`Upscale 2×/4×`** (`upscale`) y **`Outpaint/Reframe`** (`reframe` al tirar del borde de `Crop` hacia fuera). Resultado siempre como capa no destructiva superior. | Proveedor IA (`ops.ts`) · **`CostTag` + `SpendConfirm`** |
| **5. Lote desde `Library`** | `Copy Develop` en `Photo` + selección múltiple en `Library` → **`Apply Develop to N photos`**. Ejecución local `$0` no bloqueante sobre tiles `Float32`. Si el lote incluye pasos IA (`Remove BG`, `Upscale`), pide **una sola `SpendConfirm`** con coste total `N × unidad`. | Local **`Free`** (o 1 **`SpendConfirm`** si IA) |

> **Cero carga ociosa:** el histograma muestrea una miniatura `<= 256 px` **solo mientras el módulo está expandido y visible**; al cerrarlo o salir de `Photo` libera el muestreo (`0 ms/frame`).

---

## 3. Modo Editor de Video (`Video` — Higgsfield + Open Montage / CapCut)

Unifica dirección generativa por plano y montaje ligero para reels/anuncios sin convertirse en un NLE intimidante.

### 3.1 Dirección de Plano (*Shot Director*) sobre `video.node.ts` y `officialLimits.ts`

En [video.node.ts](../../src/engine/nodecore/types/video.node.ts) (`L3-14`) existen `prompt`, `first`, `last`, `ref`, `refVideo` y `audio`; en [types.ts](../../src/engine/types.ts) (`L65-88`) `InputSlots` declara `firstFrame`, `lastFrame`, `frameRules` (`refsWithFirst`, `refsWithLast`, `lastNeedsFirst`) y `keyframes`; y [officialLimits.ts](../../src/engine/officialLimits.ts) (`L41-47`, `L76-82`) fija los topes reales por modelo (`Seedance 2.0`: 9, `Wan 3.0`: 10, `MiniMax H3`: 9, `Kling O3/v3`: 7, `Grok Imagine Video 1.5`: 14, `Veo 3.1`: 3):

1. **Selector visual de Cámara (*DoP* + *Mix*):**
   - `Camera ▾` en `ChipPop` con teselas visuales: **`Static`**, **`Dolly In`**, **`Dolly Out`**, **`Orbit`**, **`Crane`**, **`Handheld`**, **`Pan`** + intensidad (`Subtle / Medium / Strong`).
   - **Ranura *Mix*:** combina cámara A + B (p. ej. `Dolly In + Orbit`) con un deslizador de balance `A ↔ B` sin curvas 3D.
   - **Alineación con [video-quality.md](../video-quality.md):** serializa la dirección respetando `settings.realism` (`balanced / everyday / cinematic / none` en `src/engine/realism.ts`), `VIDEO_REALISM_POLICY` y el bloque `style` único de `applyPlanStyle` (`src/engine/continuity.ts:103`).
2. **Ranuras explícitas `First Frame ↔ Last Frame` + Cupo Real:**
   - Dos miniaturas emparejadas con botón `Swap ⇄` ligadas a `first`/`last` de `video.node.ts` y a `slots.firstFrame`/`slots.lastFrame`.
   - Si el modelo no acepta `lastFrame`, la ranura se deshabilita con motivo breve en tooltip y sugerencia 1 clic de modelo compatible; si `frameRules.lastNeedsFirst` falta, marca `Req: First` sin párrafos.
   - Junto a `@Referencias` muestra el contador vivo de `refsLimit(schema, count)` (ej. `2/7 refs · Kling O3`).
   - Acción directa `Extraer último fotograma` (`extract_frame`, `$0`) para encadenar `Shot N → Shot N+1` (`continue` / `video_extend`).

### 3.2 Doble escala temporal (`Scenes ↔ Tracks`) en el Cajón Inferior

```mermaid
flowchart LR
    S["Defecto: Tira de Escenas (Storyboard / Backlot)\n[Shot 1 · 3.5s] → [Trans] → [Shot 2 · 4.0s] → [+ Plano]"]
    T["Expandido (1 clic / Shift+T): Timeline Magnético\nV2 Compound Clip (Design) · V1 Video · T1 Subs · A1 Voz · A2 Música"]
    S -- "Expandir pistas" --> T
    T -- "Plegar a Escenas" --> S
```

1. **Defecto — Tira de Escenas (*Storyboard / Backlot*, Open Montage + Adobe Express):**
   - Tarjetas compactas (`Shot 1 · 3.5s`, `Shot 2 · 4.0s`) reordenables (`drag` o `Alt+←/→`), transición entre tarjetas (`Cut`, `Crossfade`, `Dip`), chip `@Sujeto` y menú por plano: **`Regenerate shot`** (re-lanza solo ese plano conservando `style` y `First/Last` sin romper la secuencia; exige `SpendConfirm`), **`Extend`** (`video_extend`), **`Restyle`** (`video_edit`) y **`Duplicate`**.
   - Puente directo con `PlanCard` (`card-v-decision`): el agente propone guiones multi-plano como *Backlot* local auditable antes de gastar saldo.
2. **1 clic en `Expandir pistas` (`Shift+T`) — Timeline Magnético Multipista (CapCut ligero):**
   - Carriles **`V1..Vn`**, **`T1` (Subtítulos)** y **`A1..An`** con **`Split (S)`**, **`Trim In/Out`** magnético, **`Speed Ramp`** (`0.25×–4×` con preservación de tono) y **`Freeze Frame`** (`extract_frame`).
   - **`Compound Clips` vivos de `Design`:** insertar un documento/página de `Design` en `V2` lo vincula por `docId` (títulos, tercios inferiores, *Brand Sync*); editar en `Design` actualiza `Video` al instante sin PNGs intermedios.
   - **Exportación asistida local:** aprovecha `join_clips` ([ops.ts](../../src/engine/ops.ts) `L328-341`, `$0`, con auto-ducking y `loudness: 'social'` `-14 LUFS`), ampliado con **WebCodecs** / FFmpeg local para transiciones, *Compound Clips* y *Speed Ramp*.

---

## 4. Modo Editor de Audio (`Audio` — Beat Sync + Voz + Mezclador 3 Carriles)

### 4.1 Corrección inmediata de la fractura `Audio` vs `Music`

Hoy existe una fractura verificable en el código:
- [AgentModelControls.tsx](../../src/components/composer/AgentModelControls.tsx) (`L18`) etiqueta `audio: 'Music'` en `Studio > Models`.
- [SpacePanel.tsx](../../src/components/space/SpacePanel.tsx) (`L18`), [Composer.tsx](../../src/components/composer/Composer.tsx) (`L134`), [ModeMenu.tsx](../../src/components/composer/ModeMenu.tsx) (`L11`) y [nodeUi.ts](../../src/components/node/nodeUi.ts) (`L32`) describen `audio` solo como música y letras, provocando un estado desconectado en `Create > Audio`.
- Sin embargo, [nanogptAudio.ts](../../src/engine/providers/nanogptAudio.ts) (`L46-73`) **ya integra** los 6 modelos de voz aprobados en [catalogo-voz-y-efectos.md](../catalogo-voz-y-efectos.md) (`google/gemini-3.8-flash-tts` `$0.05/1k`, `gpt-4o-mini-tts-2025-12-15`, `elevenlabs/eleven-v4-turbo`, `elevenlabs/eleven-v4`, `Minimax-Speech-2.8-Turbo/HD`) y `elevenlabs/sound-effects/v2` (`$0.002/s`) bajo `kind: 'audio'` con tags `'speech'` y `'sound effects'`.

**Solución taxonómica unificada (`Audio: Voice · Music · SFX`):**
1. Cambiar la etiqueta `Music` → **`Audio`** en `AgentModelControls.tsx:18` y exponer 3 sub-píldoras coherentes en `Studio`, `Create`, `Nodes` y la Persona `Audio`:
   - **`Voice`:** texto + selector de voz + `Delivery` (`TAKES_INSTRUCTIONS`, `nanogptAudio.ts:51`, defecto `google/gemini-3.8-flash-tts`).
   - **`Music`:** estilo/instrumentación + ranura `Lyrics` ([audio.node.ts](../../src/engine/nodecore/types/audio.node.ts)).
   - **`SFX`:** descripción sonora + duración (defecto `elevenlabs/sound-effects/v2`).
2. Sin proveedor configurado, sustituir el estado muerto por `Importar WAV/MP3 local (Free)` + acceso directo a `Settings`.

### 4.2 Editor visual ligero sobre WebAudio (autónomo o dentro de `Video`)

`AudioContext` se inicializa solo al interactuar y se suspende/cierra al volver a `Design`/`Photo`:

1. **Forma de Onda + Espectrograma (`▾ Pro`):** render a 60 fps sobre picos cacheados en Worker; `▾ Pro` añade **Espectrograma** y **EQ paramétrico de 6 bandas**.
2. **Edición no destructiva local (`$0`):** **`Trim In/Out`**, **`Split (S)`**, tiradores arrastrables **`Fade In / Fade Out`** en las esquinas del clip, ganancia `dB` con pico real y botón 1 clic **`Normalize −14 LUFS`** (ITU-R BS.1770 en Worker, alineado con `join_clips`).
3. **`Beat Sync` local (`Detect Beats · Free`):** detección de *onsets* en `OfflineAudioContext` + Worker (cero red/coste) que dibuja marcadores de compás (`--type-audio`) y habilita **`Snap cuts to beats`** en `Video` en 1 clic (reversible con 1 `Undo`).
4. **Voz limpia y Subtítulos vinculados:** **`Voice Isolate`** local WebAudio (`$0`: paso alto `80 Hz` + puerta espectral + compresor suave); **`Transcribe → Subtítulos`** (`transcribe`, [ops.ts](../../src/engine/ops.ts) `L409`) crea subtítulos editables vinculados a la onda y a `Video > T1`; **`Create Voice`** (`create_voice`, `ops.ts:399`) crea una voz reutilizable para `@Sujeto` desde `5–30 s` de locución limpia.
5. **Mezclador limpio de 3 carriles (`Voz · Música · SFX`):** `Mute (M)`, `Solo (S)`, ganancia y toggle **`Auto-Ducking`** en `Música` (`−10 dB` automático al entrar `Voz`, espejo de `join_clips`), operable solo en `Audio` o acoplado bajo `Video`.

---

## 5. Aterrizaje por Olas, Comandos `ADR 0030` y Envoltura `ADR 0031`

### 5.1 Nuevos comandos en [ADR 0030](../decisions/0030-nucleo-de-comandos.md) (`*.commands.ts`)

Cada comando declara destino explícito (`on: { session, doc | sequence }`), `available(ctx)`, 1 paso atómico de `Undo` por historial tocado y guarda `effect`:

| Comandos | Historial | `effect` | Acción |
|---|---|---|---|
| `photo.crop.set` / `photo.develop.auto` / `photo.develop.copy_apply` | `designer:<doc>` | `write` | Crop no destructivo, 1-Tap Auto-Develop local (`$0`) y lote en `Library`. |
| `photo.curves.set` / `photo.hsl.set` | `designer:<doc>` | `write` | Curva 2D `RGB/R/G/B` (extiende `fx/defs.ts`) y HSL local. |
| `photo.retouch.run` | `designer:<doc>` | `spend` | Ejecuta `remove_object`, `edit_region`, `remove_bg`, `relight`, `upscale`, `reframe`. |
| `video.seq.create` / `video.shot.reorder` / `video.shot.set_camera` | `timeline:<seq>` | `write` | Escenas, dirección DoP (*Camera* + *Mix*) y `First ↔ Last`. |
| `video.clip.split` / `video.clip.trim` / `video.clip.speed` | `timeline:<seq>` | `write` | Edición magnética en `Tracks` y enlace de `Compound Clips`. |
| `video.shot.generate` / `video.seq.export` | `timeline:<seq>` | `spend` / `write` | Regeneración individual (`spend`) y exportación local (`join_clips`, `write`). |
| `audio.clip.trim` / `audio.clip.fade` / `audio.clip.normalize` | `audio:<doc>` / `timeline:<seq>` | `write` | Edición WebAudio `$0` (`Trim`, `Fade`, `dB`, `-14 LUFS`, `Voice Isolate`). |
| `audio.beats.detect` / `audio.beats.snap_video` / `audio.mix.set_lane` | `timeline:<seq>` | `write` | `Beat Sync` local, ajuste de cortes y mezclador 3 carriles (`Auto-Ducking`). |
| `audio.generate` / `audio.transcribe_subs` | `audio:<doc>` | `spend` | Generación `Voice/Music/SFX` (`nanogptAudio.ts`) y `transcribe` a subtítulos. |

### 5.2 Envoltura sin duplicar estado en `Nodes`/`Omnicanvas` ([ADR 0031](../decisions/0031-nucleo-de-nodos.md))

Cada modalidad se expone como descriptor puro en `src/engine/nodecore/types/*.node.ts` usando el único resolvedor, firma de frescura y edición con precondición de revisión:
- **`develop.node.ts` (nuevo):** `image → image` local (`$0`) sobre `DevelopSettings + Curves 2D + HSL + LUT`; la UI de `Photo` y el nodo leen/escriben el mismo objeto.
- **`video.node.ts` (extensión):** conserva sus 6 puertos (`prompt`, `first`, `last`, `ref`, `refVideo`, `audio`) y añade parámetros `cameraPrimary`, `cameraMix`, `cameraBalance`, `realism` bajo `officialLimits.ts`.
- **`sequence.node.ts` (nuevo):** envuelve `VideoSequence` (`shots[]`, `compoundDocs[]`, `audioMix`) para cablear múltiples `video.node.ts` hacia una salida `video`.
- **`audio.node.ts` (extensión) + `audiomix.node.ts` (nuevo):** añade `subkind: 'voice' | 'music' | 'sfx'` a `audio.node.ts` y envuelve los 3 carriles (`voice`, `music`, `sfx`, `autoDuck`, `lufsTarget`) en `audiomix.node.ts`.

### 5.3 Salvaguardas y contrato de verificación

- **Datos ([ADR 0001](../decisions/0001-proteger-datos.md), [ADR 0022](../decisions/0022-guardado-local-first-sin-bloqueo.md)):** medios originales inmutables por hash/ID (`raw:<sourceHash>`, `asset:<id>`); toda edición guarda solo recetas JSON sin bloqueo.
- **Presupuesto y claves ([ADR 0004](../decisions/0004-coste-maximo.md), [ADR 0021](../decisions/0021-esquema-derivado-sin-envio.md)):** cero claves en puertos; operaciones locales garantizan `$0`; toda llamada `spend` pasa por `SpendConfirm` con reconciliación por ID (sin cobro duplicado).
- **Checks (`scripts/check-all.mjs`):** `check-gui.mjs` (solo `InlineControls` y `SpendConfirm`, cero `confirm()`/`<input type="range">` crudos), `check-functions.mjs` (preservar etiquetas accesibles), `check-sizes.mjs` (`<= 30 KB` por archivo) y `check-node-descriptors.mjs`.

### 5.4 Aterrizaje por Olas

| Ola | Entregables | Verificación de cierre |
|---|---|---|
| **Ola 0 · Saneamiento Audio** | `Music` → `Audio` en `AgentModelControls.tsx:18`; sub-píldoras `Voice · Music · SFX` sobre `nanogptAudio.ts`; fin del estado muerto en `Create > Audio`; `← Volver` desde `Studio`/`Library`. | Selección real de los 6 TTS + SFX + Música; importación local `$0`; `check-all.mjs` verde. |
| **Ola 1 · Persona `Photo`** | Conmutador de Personas (`0 px` timeline), `Crop & Straighten`, `DevelopLayerFields` en todo raster 8/16/32-bit, `1-Tap Auto-Develop`, `Antes \| Después (\)`, Curva 2D + Histograma vivo, retoque IA en lienzo y lote en `Library`. | E2E en `dev:sandbox`: revelar JPEG + curva 2D + crop + antes/después (1 paso `Undo` cada uno), 0 red en local, lote de 3 fotos fluido. |
| **Ola 2 · Persona `Video`** | *Shot Director* (DoP + *Mix*), `First ↔ Last` ligado a `InputSlots`/`officialLimits.ts`, Tira de Escenas + `Expandir pistas` (`Split`, `Trim`, `Speed Ramp`, `Compound Clips` de `Design`, export `join_clips`). | E2E: 3 shots + 1 `Compound Clip` vivo (editar en `Design` actualiza `Video`), alternar `Escenas ↔ Pistas`, `0 px` timeline en `Design`/`Photo`. |
| **Ola 3 · Persona `Audio` + Nodos** | Onda WebAudio + `Fade` + `-14 LUFS`, `Beat Sync` local (`Snap cuts to beats`), `Voice Isolate`, `Transcribe → Subs`, 3 carriles (`Auto-Ducking`) y `develop/sequence/audiomix.node.ts`. | E2E: beats locales (`$0`), ducking, `AudioContext` cerrado al volver a `Design`, `22/22` checks en verde. |
