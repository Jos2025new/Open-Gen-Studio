# 04 — Principios Transversales de Interacción, Divulgación Progresiva, Personalización y Ergonomía Multi-dispositivo

> **Propósito:** Definir la física común de interfaz, divulgación progresiva, presupuestos espaciales (Móvil, Tablet y PC) y personalización modular de **Open Gen Studio (OGS)** para sus cuatro modalidades (**Diseño**, **Fotografía**, **Video** y **Audio**).
> **Principio rector:** *Ultraligero y sin fricciones por defecto; profundo, técnico e ilimitado a 1 clic de distancia.*

---

## 0. Diagnóstico del Código Actual y Gramática Universal

El contraste entre guías modernas de HCI/accesibilidad (**WCAG 2.2 AA/AAA**, **Apple HIG**, **Material 3**) y los componentes actuales en `src/styles/` y `src/components/ui/` define nuestro punto de partida:

| Dimensión | Implementación actual (`src/`) | Brecha detectada | Solución UX-Next |
|---|---|---|---|
| **Campos de ajuste** | `InlineSlider`, `InlineToggle`, `InlineChoice`, `InlineColor`, `InlineSelect` (`src/components/designer/InlineControls.tsx`, `ADR 0013`, `36px`). | Celdas como `.xywh-cell` (`src/styles/designer.css`) carecen de *scrubbing* en etiqueta y expresiones aritméticas (`1920/2`). | *Label scrubbing* universal (`Shift` `×10`, `Alt` `×0.1`), expresiones inline y reset con `Alt+Clic` / doble clic. |
| **Objetivos táctiles** | `--control-h: 2rem` (`32px`) en `src/styles/tokens.css`; `.icon-btn-sm` mide `1.6875rem` (`27px`) en `src/styles/ui.css`. | Incumple el mínimo táctil óptimo de `44×44px` (**WCAG 2.2 `2.5.5` / Apple HIG**) en `@media (pointer: coarse)`. | Token adaptativo: `32px` en `pointer: fine` y `--control-h: 2.75rem` (`44px`; `48px` en primarios) en `pointer: coarse`. |
| **Vista móvil (`<= 480px`)** | `@media (max-width: 540px)` en `src/styles/designer.css:5` divide `.stage { height: 45vh }` y `.layers-panel { max-height: 45vh }`. | Reduce el lienzo útil a `< 45%` del alto y crea doble scroll vertical que compite con el trazo/paneo. | `.stage` a `100dvh` con **lienzo libre `>= 75%`**; todo inspector pasa a **Bottom Sheet** (`peek` / `half` / `full`). |
| **Ergonomía Tablet** | `panelSide: 'left' \| 'right'` (`src/components/designer/panelModules.ts`) y `.designer-side.is-side-right` (`src/styles/tool-dock.css`). | Sin modo global **Zurdo/Diestro** en 1 clic, riel de pulgar (*Size/Opacity + modificador*) ni gestos de 2/3 dedos. | Espejado bimanual en 1 toque, `Thumb Quick Rail` para mano auxiliar y mapa gestual con rechazo de palma. |
| **Acción contextual** | `ContextStrip.tsx` acoplado sobre `ToolDock` o dentro de `EditCard`. | Exige viajes visuales largos entre el objeto en el lienzo y el borde inferior de la pantalla. | **Contextual Action Strip** flotante junto al AABB de la selección sin ocluirla. |
| **Personalización PC** | `CommandPalette.tsx` (`Ctrl+K`, `ADR 0030`) y `PanelRail.tsx` con Z flotante `41..52` bajo `.popover` (`100`) y `.tooltip` (`200`). | Faltan perfiles conmutables (*Workspaces*), barra `Quick Access` fijable y activación modular de herramientas pro. | Sistema **Tu Estudio a Medida**: 5 perfiles instantáneos, layouts por viewport, `Quick Access` y módulos bajo demanda. |

### Gramática Invariante en 4 Tiempos

Toda interacción en las cuatro modalidades obedece una misma cadena cognitiva:

```mermaid
flowchart LR
    S["1. Selección / Foco\n(Clic, lazo, playhead, @mención)"] --> A["2. Acción Contextual (Capa 1)\n(3–5 verbos junto al sujeto)"]
    A --> I["3. Inspector Preciso (Capa 3)\n(Sección pertinente + Dirty-Pin)"]
    I --> H["4. Comando Reversible (ADR 0030)\n(invoke/run → 1 paso Undo/Redo)"]
    A --> H
```

1. **Selección:** 1 clic selecciona y habilita transformación; doble clic entra en sub-edición (nodos, recorte de máscara, texto in-situ o *trim* fino de clip).
2. **Acción contextual:** Emergen junto al elemento solo las 3–5 acciones de mayor probabilidad para su tipo.
3. **Inspector de precisión:** `⋯` o `Properties` abre el ajuste exacto sin modales bloqueantes.
4. **Comando reversible:** Cada gesto agrupa sus mutaciones (`openHistoryGroup`, `ADR 0030`) en **1 único paso de `Undo`**, sea ejecutado por ratón, gesto táctil, `Ctrl+K`, agente IA o CLI externo.

---

## 1. Arquitectura de Divulgación Progresiva en 3 Capas ("Simple por defecto, Ilimitado a 1 clic")

**Regla de Cero Relleno Textual:** Prohibido insertar oraciones explicativas permanentes en barras o inspectores. Siguiendo `InlineControls.tsx` (`ADR 0013`) y `tokens.css` (`ADR 0024`), cada fila se explica sola: etiqueta corta (`1–2 palabras`), barra de relleno `--fill` y valor numérico tabular (`tabular-nums`). Las descripciones viven en `TooltipLayer.tsx` (`500ms`) y se suprimen sobre popovers abiertos (`src/styles/tool-dock.css:305`).

### Capa 1 — En el Objeto (`Contextual Action Strip`)

Píldora flotante (`height: 2.25rem` PC / `2.75rem` táctil; `--bar-bg`, `--shadow-float`, `border-radius: var(--r-full)`) anclada al AABB proyectado del objeto activo:
- **No-oclusión determinista:** Centrada `12px` encima del AABB; si colisiona con `TopBar` (`< 56px`), salta `12px` debajo del AABB; si el elemento llena el visor, se estaciona `12px` sobre el `ToolDock` sin tapar el centro.
- **Auto-ocultación en gesto:** Durante `pointerdown` + arrastre/pintura pasa a `opacity: 0; pointer-events: none` (`80ms`) y reaparece en `pointerup`.
- **Presupuesto estricto:** **3 a 5 acciones primarias + `⋯`** (sin salto de línea):

| Tipo de Sujeto | Acción 1 | Acción 2 | Acción 3 | Acción 4 | `⋯` (Más / Inspector) |
|---|---|---|---|---|---|
| **Vector / Forma** (`VectorShape`) | Cápsula `Fill · Stroke` (`PaintSwatch` + token) | `Edit Nodes` o `Corner Radius` | `Boolean` o `Align` (`N > 1`) | `AI Vectorize / Restyle` | Orden Z, agrupar, `Select Same`, Props |
| **Raster / Foto** (`RasterLayer`) | `Remove BG` (a máscara limpia) | `Generative Fill / Inpaint` | `Auto-Develop / Relight` | `Crop & Mask` | Convertir capa, rasterizar FX, Props |
| **Texto** (`TextLayer`) | `Font Family + Weight` (`FontThumb`) | `Font Size` (*scrub* directo) | `Color / Brand Token` | `Align & Auto-fit` | OpenType, kerning/leading, a curvas |
| **Clip de Video** (Shot / Pista) | `Split` (`S`) / `Trim` | `Speed / Ramp` (`0.25×–4×`) | `AI Extend / Restyle Shot` | `Transition / Keyframe` | Extraer audio, reemplazar toma, proxies |
| **Clip de Audio** (Voz / Música / SFX) | `Split & Crossfade` | `Gain` (`dB` con pico) | `Voice Isolate / Denoise` | `Beat-Mark / Auto-Duck` | Normalizar LUFS, fase, transcribir |

### Capa 2 — En la Mano (`Dock Primario + Controles Nucleares`)

El `ToolDock` (`src/components/designer/ToolDock.tsx`, `src/styles/tool-dock.css`) mantiene siempre a mano —a 0 clics de navegación y sin requerir atajos— las familias de herramientas y una fila invariante (`.tool-dock-variants.is-fixed`) de altura fija (*zero layout shift*):
- **Modalidades Gráficas (Diseño y Foto):** **`Size`** (`BrushSizeField.tsx` logarítmico) · **`Opacity / Flow`** (`BrushQuick.tsx` + `LockAlphaButton`) · **`Color + Texture / Blend`** (`.quick-color-pair` + grano/papel de `ADR 0013`).
- **Modalidades Temporales (Video y Audio):** **`Play/Pause · Timecode · Split`** · **`Volume/Gain · Speed`** · **`Style/Model · CostTag`** (selector compacto de modelo generativo junto a `CostTag` de `src/components/ui/primitives.tsx` con coste estimado transparente o `Free`).

### Capa 3 — Bajo Demanda (`Inspector Modular + Popovers Técnicos + Modo Experto`)

Gobernada por `PanelRail.tsx` y `panelModules.ts` (`src/styles/right-panel-modular.css`) bajo tres reglas estrictas:

1. **Filtrado Contextual Estricto:** `PropertiesModule` renderiza únicamente las secciones aplicables al sujeto seleccionado. No exhibe bloques grises inactivos: ej. `DevelopLayerFields` (`DevelopPanel.tsx`: `Exposure EV`, `Temperature K`, `Highlights/Shadows`, `View transform`) aparece solo cuando la capa tiene fuente RAW/EXR o el usuario activa `+ Develop`; `FxPanel.tsx` lista solo chips `.panel-fx-chip.is-active` más `+ Add FX`.
2. **Persistencia de Parámetros Modificados (*Dirty-Pin Rule*):** Cualquier propiedad cuyo valor difiera de su default (`value !== defaultValue`, ej. `exposureEv: +0.7`, `blend: 'multiply'`, `softProof: true`, `lowCutHz: 90`) **permanece anclada y visible** aunque su subsección avanzada se pliegue o se desactive el Modo Experto. Muestra una marca lateral (`2px` `--accent`), un punto `.pc-dot` en cabeceras plegadas y permite **resetear al neutro con `Doble clic` o `Alt+Clic`** (1 paso de `Undo`).
3. **Compuerta a Modo Experto en 1 Clic:** Botón `▾ Pro` por módulo o activación por perfil sin cambiar de espacio:
   - *Color e Impresión:* De rueda/Hex/Tokens (`InlineColor`) → canales **Lab / CMYK / RGB Float32**, curvas por canal, **Soft-Proof ICC** (LUT 33³) y preflight **PDF/X-4** (`ColorSpacesPanel.tsx`, `ColorSetupControl.tsx`).
   - *Pintura:* De Tamaño/Opacidad/Dureza → motor de **Dabs** (`ADR 0027`), **Grafito medido** (`ADR 0028`), elipse `BrushTipShape.tsx` y dinámica de presión/inclinación.
   - *Foto y Video:* De sliders básicos → **Scopes en vivo** en `NavigatorModule` (Histograma RGB/Luma, Waveform, Vectorscopio), vistas **AgX / ACES** y máscaras de luminancia.
   - *Composición y Nodos:* De capas/chips `FX` → apertura directa como **Grafo de Nodos / Expresiones** (`ADR 0031`) con cables de parámetros y semillas.
   - *Audio:* De volumen/limpieza IA → **Espectrograma**, **EQ Paramétrico** de 6 bandas con RTA, compresión dinámica y medidor **LUFS / True Peak**.

---

## 2. Modelo Transversal Unificado para las 4 Modalidades Creativas

Diseño, Foto, Video y Audio comparten **exactamente la misma anatomía de 7 piezas** y los acentos semánticos `--type-text`, `--type-image`, `--type-video` y `--type-audio` (`src/styles/tokens.css:31-34`):

| Pieza Física de UI | **Diseño (`Design`)** | **Fotografía (`Photo`)** | **Video (`Video`)** | **Audio (`Audio`)** |
|---|---|---|---|---|
| **1. Lienzo / Visor Central** (`Stage` + `ZoomPill`) | Mesa vectorial/raster infinita o multipágina, reglas, guías y `SnapIndicator`. | Mesa de luz lineal Float32, zoom `1:1`, `SampleLoupe` y vista dividida `Antes \| Después` (`\`). | Monitor de programa (`16:9`, `9:16`, libre), *safe areas*, *onion skin* de continuidad y transporte. | Visor de onda multicanal / espectrograma sincronizado al playhead (con miniatura de video opcional). |
| **2. Pila / Línea No Destructiva** (`Layers` ↔ `Tracks`) | Pila 2D (`vector`, `raster`, `text`, `group`), fusión, opacidad y bloqueo alfa. | Revelado RAW base + capas de retoque/clonado + capas de ajuste con máscaras. | **Pistas 2D+t** (Video `V1..Vn`, Subtítulos, Audio `A1..An`) con idéntico ojo, candado, opacidad y orden Z. | **Pistas no destructivas** (Voz, Música, Ambientes, SFX) con `Mute`, `Solo`, envolventes y mezcla ligera. |
| **3. Dock de la Modalidad** (`ToolDock` / Capa 2) | `Select (V)`, `Node (A)`, `Pen (P)`, `Shape (R)`, `Brush (B)`, `Eraser (E)`, `Text (T)`, `Zoom (Z)`. | `Crop (C)`, `Heal/Inpaint (J)`, `Mask Brush (B)`, `Grad/Radial (M)`, `Sampler (I)`, `Zoom (Z)`. | `Select (V)`, `Split (S)`, `Slip/Trim (Y)`, `Captions (T)`, `Keyframe (K)`, `Zoom (Z)`. | `Range/Select (V)`, `Split (S)`, `Fade (F)`, `Spectral Brush (B)`, `Marker (M)`, `Zoom (Z)`. |
| **4. Contextual Action Strip** (Capa 1 en objeto) | Fill/Stroke, Editar nodos, Booleanas, Alinear, Vectorizar IA. | Quitar fondo, Inpaint IA, Auto-Develop, Relight, Recortar. | Split, Velocidad, Extender shot IA, Transición, Estabilizar. | Split/Fade, Ganancia dB, Aislar voz, Marcar beats, Ducking. |
| **5. Inspector Modular** (`PanelRail` / Capa 3) | Geometría `XYWH`, Tipografía, `TokenFields`, `Color` Lab/CMYK, `FX`. | `DevelopLayerFields` (EV, WB, AgX/ACES), Curvas, HSL, Lente, `Soft-Proof` + Histograma. | Transformación de clip, Color primario, Velocidad por curva, Subtítulos, Waveform/Vectorscopio. | EQ paramétrico, Compresor, De-esser/Reverb, Paneo estéreo, sonoridad **LUFS**. |
| **6. Asistente / Generador IA** (`Conversation` / `Composer`) | Variantes de diseño, SVG, maquetación y edición por `@capa` (`ReferenceMentions.tsx`). | Inpaint/outpaint por máscara, reiluminación y super-resolución con `SpendConfirm`. | Generación de shots, interpolación *start/end frame*, continuidad de sujeto y *B-roll*. | Voz TTS/conversión, música adaptada a duración exacta y SFX sincronizados a marca temporal. |
| **7. Historial / Comandos** (`ADR 0030` + `Ctrl+K`) | `designer.doc.*`, `designer.layer.*`, `designer.paint.*`, `designer.fx.*` (`designer:<doc>`). | Comparte `designer:<doc>` (`develop.*`, `color.*`, `proof.*`) + *Snapshots* comparables. | `video.timeline.*`, `video.clip.*` sobre `timeline:<seq>` con deshacer atómico de *ripple*. | `audio.track.*`, `audio.clip.*`, `audio.mix.*` sobre `timeline:<seq>` o `audio:<doc>`. |

### Invariantes vs. Cambios Controlados al Conmutar
- **Permanece idéntico (aprender uno = saber usar los cuatro):** Atajos de 1 tecla (`V` selección, `B` brocha/máscara, `S` corte temporal, `Z` zoom, `Ctrl+Z` deshacer, `Ctrl+K` paleta); todos los controles numéricos y de color (`InlineControls`); modelo de menciones `@` en el chat; control de presupuesto (`CostTag` + `SpendConfirm`); e intercambio directo de activos por `assetId` sin reexportar archivos.
- **Cambia de forma predecible:** En `Video` y `Audio` emerge el cajón inferior `Timeline Drawer` (plegable con `Shift+T` y redimensionable), `Espacio` alterna `Play/Pause` (mientras arrastrar con botón central o dos dedos desplaza la vista) y `NavigatorModule` conmuta de miniatura 2D a Scopes/Medidores en tiempo real.

---

## 3. Ergonomía Exacta por Dispositivo y Presupuestos de Pantalla

```mermaid
flowchart LR
    D["Detección Viewport + Puntero"] --> M["Móvil (320–480px, coarse)\nLienzo >= 75% · Targets >= 44px\nBottom Sheets (peek/half/full)"]
    D --> T["Tablet (768–1180px, pen+touch)\nLienzo >= 82% · Zurdo/Diestro 1 clic\nThumb Quick Rail + Gestos 2/3 dedos"]
    D --> P["PC (1280px+, fine+kbd)\nPanelRail acoplable/flotante (Z 41..52)\nCtrl+K (111+ cmds) · Cursor HUD + Scrub"]
```

| Presupuesto / Regla | Móvil (`320px–480px`) | Tablet (`768px–1180px`) | PC / Escritorio (`1280px+`) |
|---|---|---|---|
| **Lienzo / visor libre mínimo** | **`>= 75%` del `dvh`** (`>= 88%` al trazar/reproducir). | **`>= 82%` del viewport** (`>= 94%` en Focus). | **`>= 72%`** con inspector abierto; **`>= 88%`** con riel `3rem`. |
| **Objetivo interactivo (`--control-h`)** | **`>= 44×44px` (`2.75rem`)**, primarios `48px`, gap `>= 6px`. | **`40×40px` (`2.5rem`)**; **`44×44px`** en riel de pulgar. | **`32×32px` (`2rem`)** barras; **`36px`** filas `InlineControls`. |
| **Contenedor de inspectores** | **Bottom Sheet único** con 3 detents (`18dvh` / `52dvh` / `90dvh`). | **Drawer lateral** sobre `PanelRail` (cierra al tocar fuera salvo `Pin`). | **Módulos apilados** (`.modular-stack`) + **ventanas flotantes** (`Z 41..52`). |
| **Navegación global (`Sidebar`)** | Integrada en `TopBar` (`[☰•]`, `0px` de ancho lateral). | Plegada (`sidebar-folded`) por defecto. | Columna `3.5rem` (`13rem` expandida) o plegada. |

### 3.1 Móvil (`320px–480px`, 1 Mano / Arco del Pulgar)
1. **Lienzo Libre `>= 75%` (Reemplazo de `designer.css:5`):** Se elimina el apilado `45vh + 45vh`. `.stage` ocupa `100% × 100dvh` al fondo. El cromado permanente se limita a `TopBar` de 1 fila (`44px`: `[☰•] [Doc ▾] [↶] [↷] [Export]`) + `Bottom Bar` compacta (`56px` + `env(safe-area-inset-bottom)`: `[Tools] [Adjust] [Layers] [AI ✨] [More]`). En `360×800px` esto consume solo `12.5%` (`100px`), dejando **`87.5%` libre** (`>= 75%` incluso en `320×568px` con `Contextual Strip` activo).
2. **Objetivos Táctiles `>= 44px` (`WCAG 2.2 2.5.5` / Apple HIG):** En `@media (pointer: coarse)` `--control-h` escala a `2.75rem`. Iconos menores (ojos de capa, cierres, tiradores) amplían su caja táctil con pseudo-elementos `::after { inset: -6px }` sin engordar su trazo visual.
3. **Bottom Sheets con 3 Detents y Alternativa sin Arrastre (`WCAG 2.2 2.5.7`):**
   - `peek` (`18dvh`): expone el slider activo o la capa actual dejando **`> 75%` del lienzo despejado** para previsualizar en vivo.
   - `half` (`52dvh`): árbol de capas, canales de color, efectos o conversación con el agente.
   - `full` (`90dvh`): biblioteca de activos, historial de generaciones o ajustes.
   - **Accesibilidad sin drag:** Tocar el *handle* superior (`48×24px`) cicla `half → full → peek` con un solo toque, acompañado de botón explícito `✕` (`44×44px`).
4. **Cero Solapamientos:** Un único *Bottom Sheet* activo a la vez (cambiar de panel conmuta su contenido sin apilar hojas); los `Toasts` bajan de `TopBar` (`top: 3.25rem`) y nunca tapan la barra del pulgar.

### 3.2 Tablet (`768px–1180px`, Lápiz en Mano Dominante + Mano Auxiliar)
1. **Conmutador Zurdo / Diestro en 1 Clic (`handedness: 'right' | 'left'`):** Extiende `togglePanelSide` (`panelModules.ts`) y `.designer-side.is-side-right` (`tool-dock.css`):
   - *Diestro (`right`):* `Thumb Quick Rail` + herramientas a la **izquierda** (mano libre sin tapar el lienzo con el brazo del lápiz); `PanelRail` plegado a la **derecha**.
   - *Zurdo (`left`):* Inversión simétrica instantánea en 1 toque (`Thumb Quick Rail` a la **derecha**, inspectores a la **izquierda**).
2. **Riel Lateral de Pulgar (`Thumb Quick Rail`, estilo CSP / Procreate):** Cápsula vertical centrada al alcance del pulgar auxiliar con:
   - **2 Sliders verticales continuos:** `Size` arriba y `Opacity / Flow` (o `Gain`) abajo, con vista previa central en `BrushCursor.tsx`.
   - **Modificador Táctil Momentáneo (`Shift` / `Alt`):** Mantener pulsado `Alt` con el pulgar mientras el lápiz toca el lienzo activa el cuentagotas `SampleLoupe` y regresa a la brocha al soltar; mantener `Shift` restringe trazos rectos, ángulos de `15°` y proporciones.
   - **Botones rápidos `[↶ Undo]` y `[Eraser toggle]`** en la base del riel.
3. **Gestos Estándar y Rechazo de Palma:** Al detectar `pointerType === 'pen'`, el dedo simple deja de pintar por accidente (solo panea o queda inerte). Gestos universales: **2 dedos tap = `Undo`**, **3 dedos tap = `Redo`**, **pellizco de 2 dedos = `Zoom + Pan + Rotación` con snap suave a `0°` (`±4°`)**, y **pellizco rápido de cierre = `Fit to Screen`** (`ZoomPill`).

### 3.3 PC / Escritorio (`1280px+`, Ratón + Teclado)
1. **Paneles Acoplables y Flotantes (`PanelRail`):** Apilado redimensionable por teclado y ratón (`.dock-module-resizer`), `hoverPeek` sin robo de foco, doble dock izquierda+derecha en `>= 1600px` y diálogos flotantes con `Pin` en banda Z estricta `41..52` (siempre debajo de `.popover` `100`, `CommandPalette` `100+` y `.tooltip` `200`).
2. **`Ctrl+K` / `Cmd+K` Universal (`111+` Comandos Parametrizados):** `CommandPalette.tsx` y `commandPaletteModel.ts` indexan las `7+` áreas de `ADR 0030` con búsqueda por alias, visualización de atajos (`COMMAND_SHORTCUTS`), motivo explícito de disponibilidad (`available(ctx)`) y formulario Zod autogenerado con guarda para acciones `spend` / `delete`.
3. **HUD Rápido bajo Cursor y Scrubbing Numérico:**
   - `Alt + Clic Derecho + Arrastrar`: eje X ajusta `Size` / zoom de pista; eje Y ajusta `Hardness / Opacity` / ganancia sobre el cursor.
   - Tecla `Q`: abre paleta radial bajo el puntero con herramientas recientes, swatches y acciones de Capa 1.
   - **Scrubbing + Matemáticas:** Arrastrar horizontalmente (`ew-resize`) cualquier etiqueta de `InlineSlider` o `.xywh-cell` modifica el valor (`Shift` `×10`, `Alt` `×0.1`); clicar el número acepta expresiones (`1920/2`, `+24`, `*1.5`).

---

## 4. Sistema de Personalización ("Tu Estudio a Medida")

Inspirado en **Obsidian** (capacidades profundas activables sin ensuciar la vista base) y **Clip Studio Paint** (espacios ergonómicos guardables y barra de comandos propia):

### 4.1 Perfiles de Interfaz Instantáneos (*Workspaces*)
Conmutables en 1 clic desde `[◫]` en `TopBar` o `Ctrl+K` sin alterar el documento:
1. **Simple** *(Default inicial y móvil)*: `Sidebar` y `PanelRail` plegados; solo Capa 1 (en objeto), Capa 2 (dock nuclear) y botón `Conversation` IA.
2. **Focus** *(`Tab` / 4 dedos)*: `0%` de paneles; lienzo al `100%` con `ZoomPill` mínimo y HUD bajo demanda.
3. **Studio Pro**: `Navigator`, `Layers` y `Properties` apilados; `Color` (Lab/CMYK + Tokens) y `FX` listos; reglas y guías activas.
4. **Fotografía**: `Navigator` en modo Histograma/Scopes, `DevelopLayerFields` RAW/EXR expandido, `Soft-Proof ICC` en barra superior y comparador `Antes | Después`.
5. **Motion & Audio**: Visor superior (`60%`) + `Timeline` multipista inferior (`40%`), transporte en Capa 2 e inspector con curvas/EQ/LUFS.

### 4.2 Layouts Propios, `Quick Access` y Módulos Progresivos
- **Layouts Guardables por Viewport:** `PanelLayout` (`panelModules.ts`) guarda configuraciones independientes por tier (`mobile`, `tablet`, `desktop`) más presets con nombre del usuario (JSON `< 2 KB` exportable y protegido por `clampAllFloating` al redimensionar).
- **Barra `Quick Access` Fijable:** Clic derecho o menú en cualquier comando de `Ctrl+K`, preset de brocha, filtro `FX` o macro `{ seq }` (`ADR 0030`) permite elegir **`Pin to Quick Access`**, anclándolo en `TopBar` o junto al riel lateral con icono propio.
- **Activación Modular de Capacidades (`Settings → Studio Capabilities`):** Subsistemas expertos (*ICC/CMYK & PDF/X-4*, *RAW/EXR 32-bit Develop*, *Video/Audio Scopes & LUFS*, *Grafo de Nodos & Expresiones*, *CLI Externo & MCP*) permanecen silenciosos por defecto y se encienden manualmente o **de forma automática contextual** al importar/invocar un recurso que los requiere (ej. abrir un `.dng`/`.exr` activa el pipeline lineal).

---

## 5. Contratos de Verificación Obligatoria

1. **Lienzo Móvil:** En `360×800` y `320×568` en reposo, el área visible de `.stage` es **`>= 75%`** del viewport; cero paneles apilados en flujo debajo del lienzo.
2. **Accesibilidad Táctil:** En `@media (pointer: coarse)`, todo control interactivo mide **`>= 44×44px`**, todo *Bottom Sheet* soporta cambio de detent por clic simple (`WCAG 2.5.7`) y se respetan `html.reduce-motion` y `html.focus-strong` (`src/styles/accessibility.css`).
3. **Fuente Única de Controles (`ADR 0013`):** Cero sliders o selectores de color crudos fuera de `InlineControls.tsx` / `primitives.tsx` en las 4 modalidades.
4. **Regla *Dirty-Pin*:** Ningún parámetro alterado respecto a su default queda oculto sin indicador visual ni reset directo.
5. **Contrato de Comandos (`ADR 0030`):** Toda operación de Diseño, Foto, Video o Audio vive en el registro de comandos, aparece en `Ctrl+K` y produce exactamente **1 paso de `Undo`** por acción o gesto continuo.
