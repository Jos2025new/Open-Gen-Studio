# 05 — Propuesta de Rediseño de `Designer`, Sistema Contextual y Ergonomía Adaptativa

> **Alcance:** Especificación ejecutable para **`Designer`**, el **sistema contextual en lienzo** y la **ergonomía adaptativa (PC · Tablet · Móvil)** basada en [01](01-estado-actual-y-motor.md), [02](02-benchmark-ia-y-modulares.md), [03](03-benchmark-suites-pro-y-tactil.md) y [04](04-principios-transversales-y-multidispositivo.md), respetando [ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md), [ADR 0013](../decisions/0013-campos-y-brocha.md) y [ADR 0030](../decisions/0030-nucleo-de-comandos.md).
>
> **Prototipo interactivo:** [prototipo-adaptativo-dispositivos.html](mockups/prototipo-adaptativo-dispositivos.html) (conmutador en vivo PC `1440px` · Tablet `820px` Zurdo/Diestro · Móvil `390px` con *Bottom Sheet* `peek/half/full` y `Simple ↔ Studio`).

---

## 1. Fin de la frustración en `Designer` (`src/components/designer/`)

El motor ya integra vectores avanzados, pintura lineal `Float32`/dabs, ICC/Soft-Proof, revelado `RAW/EXR` y `PanelRail`. La fricción actual viene de cuatro defectos de interfaz: acciones lejos del objeto, rejilla plana con botones muertos, recortes en `Brush > Settings` y posicionamiento absoluto que expulsa `ToolDock` fuera de pantalla.

### 1.1 `Contextual Action Strip` junto al objeto seleccionado

Reemplaza los saltos al borde inferior (`ContextStrip` en `ToolDock.tsx:234`) por una píldora flotante (`height: 2.25rem` PC / `2.75rem` táctil; `--bar-bg`, `--panel-line`, `--shadow-float`, `var(--r-full)`) hija de `.stage` en [Stage.tsx](../../src/components/designer/Stage.tsx).

* **Física anti-oclusión y anti-palma:**
  1. **Anclaje:** centrada **`12px` sobre el AABB** del objeto; si `top < 56px` (choque con `TopBar`), salta **`12px` bajo el AABB**; si el objeto ocupa > 80% del alto, se estaciona `12px` sobre `ToolDock`.
  2. **Auto-ocultación en arrastre:** en `pointerdown` + drag/pintura pasa a `opacity: 0; pointer-events: none` (`80ms`, sin transición en `html.reduce-motion`) y vuelve en `pointerup`.
  3. **Botón `Pin` anti-palma:** ancla la tira en la franja superior fija de `.stage` (`top: 0.75rem`) para que en tablet o precisión jamás salte de posición al cambiar de objeto.
* **Acciones exactas por sujeto (máx. 4–5 primarias + `⋯` + `Pin`):**

| Sujeto en lienzo | Acciones primarias en `ContextualActionStrip.tsx` | Popover `⋯` |
|---|---|---|
| **Forma Vectorial** (`VectorShape`) | `Fill` (`PaintSwatch` + token) · `Stroke` (`PaintSwatch` + `Width` + sub-popover `Dash / Join / Cap`) · `Rx/Ry` (viva) o `Edit Nodes` (`path`) · `Align / Boolean` (`N >= 2`) | `Select Same`, `StackOrder`, `Convert to Path`, `Properties` |
| **Texto** (`TextLayer`) | `Font` (`FontThumb`) · `Weight` · `Size` (*scrub* directo) · `Color / Brand Token` · `Align` | Interlineado, *tracking*, auto-fit, `Convert to Curves` |
| **Capa Raster / Foto** (`RasterLayer`) | `Remove BG` (a máscara editable) · `Inpaint` (con `CostTag` previo al gasto) · `Develop / Adjust` (RAW/EXR o FX tonal) · `Crop & Mask` | `Allow painting`, `Before/After`, rasterizar FX, `Properties` |
| **Grupo / Multi-selección** | `Align & Distribute` (6 ejes + huecos iguales) · `Boolean` (`Union/Subtract/Intersect/Exclude` + `Shape Builder`) · `Group / Ungroup` · `Multi-Look` (Fill/Stroke/Rx compartidos) | `Select Same`, orden Z, igualar tamaño |

* **Aterrizaje:** [ContextStrip.tsx](../../src/components/designer/ContextStrip.tsx) conserva la lógica de selección (`usePickedShape`, `multiLayerRectangles`, `multiPathTargets`, `usePickedStrokes`) y delega el render flotante en `ContextualActionStrip.tsx` con coordenadas proyectadas desde `Stage.tsx`.

### 1.2 Reforma de `ToolDock`, `QuickSettings` y Popover `Tools`

#### A. Fin de la pared plana de 26 botones con 4 `soon` deshabilitados
Hoy `ToolsGridButton` ([ToolDock.tsx:55-66](../../src/components/designer/ToolDock.tsx#L55-L66)) aplana `TOOLS_GRID_FAMILIES` ([toolboxModel.ts:31-43](../../src/components/designer/toolboxModel.ts#L31-L43)) en **26 botones** con **4 deshabilitados** (`bezier-pen`, `cutter`, `sculpt`, `blur`), además de `settings`, `grid` y `templates` en `soon`.

* **Limpieza:** cero botones `soon` deshabilitados en `ToolDock` o `ToolsPopover`. Solo aparecen herramientas operativas.
* **Agrupación por intención (`ToolsPopover.tsx`):** 4 grupos con cabecera silenciosa (`--fs-xs`, `--text-3`, activo neutro `--active-bg` según [ADR 0024 M](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)):
  1. **Selección:** Rectángulo, Elipse, Lazo, Polígono, Varita (`W`).
  2. **Forma y Vector:** Rectángulo (`R`), Elipse/Arco (`O`), Línea/Flecha, Polígono/Estrella, `Shape Builder`, Lineart, Curva (`P`).
  3. **Pintura y Relleno:** Brocha (`B`), Lápiz, Aerógrafo, Relleno (`G`), Gradiente, Cuentagotas (`I`), Borrador (`E`).
  4. **Reglas y Precisión:** Regla recta, Elipse, Perspectiva (`K`), Recortar (`C`).
* **Sub-barra etiquetada estilo Figma (`VectorEditSubBar.tsx`):** al entrar en edición vectorial (`doble clic` / `Enter`), sustituye la fila de variantes por:
  `[ Move ] · [ Lasso ] · [ Bend ] · [ Cut ] · [ Shape Builder ]   |   [ Done × ]`
  Extiende [NodeEditBar.tsx](../../src/components/designer/NodeEditBar.tsx); `Esc` retrocede un nivel sin ensuciar `Undo`.

#### B. Orden sagrado `Size → Opacity → Color (+ Textura/Gradiente)` y `QuickSettings`
Hoy [paint.tsx:93](../../src/components/designer/tools/paint.tsx#L93) intercala `flow` antes del color, [text.tsx:41](../../src/components/designer/tools/text.tsx#L41) omite `Font`/`Weight`, [shape.tsx:45](../../src/components/designer/tools/shape.tsx#L45) omite `Sides`/`Inner` y [BrushSettings.tsx:119-124](../../src/components/designer/BrushSettings.tsx#L119-L124) antepone `Color` a `Size`.

* **Contrato en [QuickSettings.tsx](../../src/components/designer/QuickSettings.tsx):**
  * **Pintura (`brush`/`pencil`/`airbrush`):** **`Size → Opacity → Color (+ Texture)`** en una fila sin scroll horizontal ni recortes (`Size >= 6.5rem`, `Opacity >= 6rem`). `Flow`, `Blend` y `Lock Alpha` pasan a chip `⋯` (o emergen si están *dirty*).
  * **Gradiente:** **`Shape → Opacity → Colors (A→B/Fade) → Reverse`**.
  * **Texto:** **`Font → Weight → Size → Color`**.
  * **Polígono / Estrella:** **`Sides (+ Inner/Round) → Stroke Width → Stroke → Fill`**.

#### C. Reparación de `Brush > Settings` y supresión de texto redundante
* **Maquetación ([BrushSettings.tsx](../../src/components/designer/BrushSettings.tsx), [BrushTipShape.tsx:29-45](../../src/components/designer/BrushTipShape.tsx#L29-L45), [tool-dock.css:95,110](../../src/styles/tool-dock.css#L95)):** en vez de embutir 4 controles en `.brush-row` dentro de media columna estrecha y forzar `height: 2.25rem` sobre `.opt-choice` (que recorta `Tip` y trunca `Roundness`), la columna izquierda (`min-width: 15.5rem`) muestra `BrushPresetMenu` → `BrushPreview` → `SizePresets` → **2 filas limpias** en orden sagrado: Fila 1 (`1fr 1fr`) = `Size` + `Opacity`; Fila 2 (`auto 1fr`) = `Color` + `Texture`. La columna derecha (`min-width: 16.5rem`) libera el alto automático en `.opt-choice`, apila `BrushTipShape` con `min-width: 11rem` para `Angle`/`Roundness` sin truncado y colapsa a 1 columna bajo `680px`.
* **Cero frases explicativas de relleno:**
  * [ToolHelp.tsx:40](../../src/components/designer/ToolHelp.tsx#L40): default `toolHelp ?? false` (activable con `?` o `Ctrl+K`).
  * [PropertiesModule.tsx:76-80, 94-98](../../src/components/designer/PropertiesModule.tsx#L76-L80): sustituye párrafos largos por contador compacto (`3 strokes` / `1 of 4 shapes`).
  * [BrushSettings.tsx:87-93](../../src/components/designer/BrushSettings.tsx#L87-L93): sustituye `PressureReadout` por dato vivo (`Pen · 64%`) o warning real (`No pen pressure`) solo cuando la dinámica por presión está activa con ratón.

### 1.3 Inspector Aditivo (`PanelRail`), *Dirty-Pin*, Corredor Libre y `Export...`

1. **Inspector derecho aditivo (`+`):** conserva `panelSide: 'right'` por defecto ([panelModules.ts:64](../../src/components/designer/panelModules.ts#L64)) pegado al borde (cero huecos muertos). En [PropertiesModule.tsx](../../src/components/designer/PropertiesModule.tsx), bloques opcionales (`Stroke`, `Effects (FX)`, `Develop RAW/EXR`, `Token Binding`) muestran cabecera compacta con **`+`** en vez de formularios vacíos y ocultan bloques ya delegados a `Transform` o `FX`.
2. **Regla *Dirty-Pin*:** todo parámetro alterado (`value !== defaultValue`) permanece visible con barra lateral `2px` `--accent` (y `.pc-dot` en cabecera si la sección se pliega); **`Alt+Clic` o doble clic** resetea al valor neutro en 1 paso de `Undo`.
3. **Corredor libre garantizado (fin del empuje de `ToolDock`):** hoy `.composer-dock` ([composer.css:10](../../src/styles/composer.css#L10), [tool-dock.css:199-234](../../src/styles/tool-dock.css#L199-L234)) compensa manualmente `--layers-w` y `Conversation` (`21.625rem`) con `width: max-content`, expulsando `ToolDock` cuando `Transform` o `Conversation` crecen. **Solución:** montar `ToolDock` y `ContextualActionStrip` **dentro de `.stage`** (`flex: 1; min-width: 0; container-type: inline-size`) con `max-width: calc(100% - 1.5rem)`. Bajo `@container stage (max-width: 560px)`, `ToolDock` pasa automáticamente a modo compacto y **jamás sale de pantalla**.
4. **Retorno de `Export...` y fin del doble `"Control center"`:**
   * Devolver **`Export…`** (`Ctrl+Shift+E`) a [DocumentMenu.tsx](../../src/components/designer/DocumentMenu.tsx) (sub-popover `ExportPanel` junto a `Save now` / `Save to Library…`) más píldora rápida **`Export`** en `TopBar` ([DesignerWorkspace.tsx:119](../../src/components/designer/DesignerWorkspace.tsx#L119)), retirándolo de `TopBarHub.tsx:163-175`.
   * Desambiguar los dos `"Control center"`: [TopBarHub.tsx:123](../../src/components/shell/TopBarHub.tsx#L123) (`[☰•]`) → **`Studio menu`**; [ComposerOptions.tsx:63](../../src/components/composer/ComposerOptions.tsx#L63) (`+`) → **`Prompt options`**.

---

## 2. Experiencia Multi-dispositivo y Personalización Real (Móvil · Tablet · PC)

### 2.1 `Simple Mode ↔ Studio Mode`, Perfiles, `Quick Access` y `Ctrl+K` (`111+` comandos)

* **Conmutador 100% presentacional `Simple Mode ↔ Studio Mode`:** botón `[◫]` en `TopBar` (`Shift+Tab`), guardado en `localStorage` (`ogs:ui-density`, fuera de la persistencia protegida de [ADR 0022](../decisions/0022-guardado-local-first-sin-bloqueo.md)). `Simple Mode` despeja `PanelRail` y controles expertos dejando lienzo `>= 86%`, `ContextualActionStrip` y `ToolDock` nuclear, **sin bloquear jamás** capas `FX`, `RAW/EXR` ni vectores editados en `Studio Mode` (mejora directa sobre Clip Studio Paint).
* **Perfiles guardables estilo Obsidian (`workspacePresets.ts`):** 5 presets instantáneos (`Simple`, `Focus`, `Studio Pro`, `Fotografía`, `Motion & Audio`) más `Save current layout…` por tier (`desktop` / `tablet` / `mobile`) en `localStorage` (`< 2 KB`).
* **Barra `Quick Access` fijable (`QuickAccessBar.tsx`):** 6–10 órdenes/presets elegidos por el usuario (`Pin to Quick Access` desde `Ctrl+K` o menú contextual) ejecutados vía `ADR 0030`.
* **Paleta `Ctrl+K` sobre los `111+` comandos de `ADR 0030`:** hoy [commandPaletteModel.ts:23-59](../../src/components/shell/commandPaletteModel.ts#L23-L59) descarta ~32 comandos (`79` ofrecidos vs `111+`) cuando un argumento es objeto, array o unión. Se amplía `fieldOf()` con tipos estructurados (`color`, `point2d`, `rect`, `asset`, `string[]`), se sincroniza `COMMAND_SHORTCUTS` ([commandPaletteModel.ts:71](../../src/components/shell/commandPaletteModel.ts#L71)) con `src/engine/shortcuts.ts` y se mantienen intactas las confirmaciones `needsStep` para `spend` y `delete`.

### 2.2 Tablet (`768–1180px`, Estilete + Mano Auxiliar)

* **Zurdo / Diestro en 1 toque (`handedness: 'right' | 'left'`):** extiende `panelSide` en [panelModules.ts](../../src/components/designer/panelModules.ts) espejando `Thumb Quick Rail` (izquierda en diestros, derecha en zurdos) frente a `PanelRail` en modo drawer con auto-cierre al trazar (salvo `Pin`), manteniendo **`>= 82%`** de lienzo libre.
* **`Thumb Quick Rail` (`ThumbQuickRail.tsx`, objetivos `44×44px`):**
  1. Dos sliders verticales (`Size`, `Opacity`) con `HUD Pill` desplazada `32px` fuera del dedo.
  2. Modificador mantenido **`Alt / Shift`** (`Alt` = cuentagotas momentáneo `SampleLoupe` al tocar con el lápiz; `Shift` = trazos rectos / `15°` / proporción).
  3. Botones rápidos **`[↶ Undo]`** y **`[Eraser]`** (`B ↔ E`).
* **Gestos y rechazo de palma:** **2 dedos tap = `Undo`**, **3 dedos tap = `Redo`**, **pellizco 2 dedos = `Pan + Zoom + Rotate`** con snap a `0°` (`Reset orientation` sin alterar zoom), y modo automático **Solo lápiz traza** al detectar `pointerType === 'pen'`.

### 2.3 Móvil (`320–480px`, Una Mano)

1. **`Home` (`HomeView.tsx`, `home.css`):** en `<= 640px`, `Sidebar` pasa a `0px` (navegación dentro del menú superior `[☰]`), eliminando colisiones en `390px`; tarjetas en columna fluida `1fr` o carrusel `scroll-snap` con targets `>= 44px`.
2. **`Studio` (`StudioBoard.tsx`, [studio.css:42](../../src/styles/studio.css#L42)):** en `<= 760px`, sustituye columnas aplastadas (`180px`) y la ocultación del tablero por pestañas superiores a ancho completo **`Chat | Board`** (`44px`, con contador vivo de generaciones en curso en `Board`).
3. **`Designer` ([designer.css:5](../../src/styles/designer.css#L5), [right-panel-modular.css:883](../../src/styles/right-panel-modular.css#L883)):**
   * **Fin del partido `45vh + 45vh`:** `.stage` ocupa **`100% × 100dvh`**; cromo fijo reducido a `TopBar` (`44px`: `[☰] [Doc ▾] [↶] [↷] [Export]`) + `Bottom Bar` (`56px + safe-area`: `[Tools] [Adjust] [Layers] [AI] [More]`), dejando **`88.1%`** libre en `390×844` y **`>= 75%`** en `320×568` (subiendo a `>= 82%` al auto-ocultar la tira en trazo).
   * **Objetivos `>= 44px`:** `--control-h: 2.75rem` en `@media (pointer: coarse)` y cajas táctiles ampliadas (`::after { inset: -0.375rem }`, cumpliendo `scripts/px-to-rem.mjs --check`).
   * **Bottom Sheet único (`MobileBottomSheet.tsx`):** sustituye todas las columnas laterales por una única hoja inferior con 3 paradas **`peek (18dvh)` / `half (52dvh)` / `full (90dvh)`**, botón `✕` (`44×44px`) y ciclado por toque en el asa (`WCAG 2.2 2.5.7`). Al tocar el lienzo para pintar, desciende a `peek` salvo `Pin`.

---

## 3. Tabla de aterrizaje técnico (techo `< 30 KB`, `G1`/`G2`, `F1`)

> **Riesgo real de `check-sizes.mjs` (`30 KB`):** `src/styles/designer.css` (**27.1 KB**), `src/styles/tool-dock.css` (**26.1 KB**) y `src/components/designer/ToolDock.tsx` (**25.9 KB**) ya rozan el tope. Toda pieza nueva se extrae a submódulos y hojas CSS limpias para no superar nunca los `30 KB`.

| Archivo / Submódulo | Base real hoy | Acción y alcance | Techo | Compatibilidad `check-gui` (`G1`/`G2`) y `check-functions` (`F1`) |
|---|---|---|---|---|
| `src/components/designer/ContextualActionStrip.tsx` | Nuevo | Píldora `12px` sobre/bajo AABB, auto-hide en drag y `Pin`; consume lógica de `ContextStrip.tsx` (`10.9 KB`). | `< 12 KB` | `G1`: solo `InlineControls`. `G2`: cero `confirm()`. `F1`: conserva `aria-label` existentes (`Edit nodes`, `Fill`, `Stroke`). |
| `src/components/designer/ToolsPopover.tsx` | Extraer de `ToolDock.tsx` (`25.9 KB`) | Popover agrupado en 4 categorías sin `soon`; reduce `ToolDock.tsx` a `< 22 KB`. | `< 8 KB` | `G1`/`G2`: limpio. `F1`: conserva las 22 herramientas activas; retirar las 4 `soon` requiere `--update` tras aprobación. |
| `src/components/designer/VectorEditSubBar.tsx` | Nuevo | Sub-barra `Move · Lasso · Bend · Cut · Shape Builder · Done ×` sobre `NodeEditBar.tsx` (`8.0 KB`). | `< 7 KB` | `G1`/`G2`: limpio. `F1`: reutiliza etiquetas de `NodeEditBar.tsx`. |
| `src/components/designer/QuickSettings.tsx` + `tools/{paint,text,shape}.tsx` | Extender (`10.0 KB`) | Impone `Size → Opacity → Color (+ Texture)`, añade `Font/Weight` (`text.tsx`) y `Sides/Inner` (`shape.tsx`). | `< 14 KB` | `G1`: 100% `InlineControls.tsx`. `F1`: solo aditivo. |
| `src/components/designer/BrushSettings.tsx` | Refactor (`21.2 KB`) | 2 filas en columna izquierda (`Size+Opacity`, `Color+Texture`); `PressureReadout` a badge vivo. | `< 22 KB` | `G1`/`G2`: limpio. `F1`: preserva todos los `aria-label`. |
| `src/components/designer/PropertiesModule.tsx` + `DirtyPinField.tsx` | Extender (`6.8 KB`) + nuevo | Secciones aditivas `+`, cero párrafos instructivos, indicador *Dirty-Pin* + reset `Alt+Clic`/doble clic. | `< 12 KB` + `< 5 KB` | `G1`: envuelve `InlineControls` sin `<input type="range">`. `G2`: limpio. |
| `src/components/designer/ToolHelp.tsx` | Ajuste (`3.7 KB`) | Default `toolHelp: false` (rescatable con `?`). | `< 4 KB` | `F1`: intactos `"Hide tool help"` / `"Show tool help"`. |
| `src/components/designer/DocumentMenu.tsx` + `DesignerWorkspace.tsx` | Extender (`11.3 KB` / `9.0 KB`) | Devuelve `Export…` a `Document ▾`, añade botón `Export` en `TopBar` y monta portal `ToolDock` dentro de `.stage`. | `< 14 KB` / `< 11 KB` | `G2`: sub-popover `ExportPanel`. `F1`: preserva etiqueta `Export…`. |
| `src/components/shell/TopBarHub.tsx` + `composer/ComposerOptions.tsx` | Ajuste (`12.4 KB`) | Renombra `"Control center"` → `"Studio menu"` (`TopBarHub`) y `"Prompt options"` (`ComposerOptions`). | `< 13 KB` | `F1`: renombrado deliberado; ejecutar `check-functions.mjs --update` tras aprobación del usuario. |
| `src/components/designer/panelModules.ts` + `workspacePresets.ts` | Extender (`16.4 KB`) + nuevo | Añade `handedness`, `uiDensity`, presets por tier y `QuickAccess` en `localStorage`. | `< 19 KB` + `< 9 KB` | Fuera de persistencia protegida (`ADR 0022`). `G2`: `MenuConfirm`. |
| `src/components/designer/ThumbQuickRail.tsx` + `MobileBottomSheet.tsx` | Nuevos | Riel tablet (`Size`, `Opacity`, `Alt/Shift`, `Undo`, `Eraser`) y hoja móvil `peek/half/full`. | `< 9 KB` c/u | `G1`: slider vertical vía `InlineSlider` en `primitives.tsx` (único archivo permitido en `G1`). `G2`: limpio. |
| `src/components/shell/commandPaletteModel.ts` + `CommandPalette.tsx` | Extender (`8.8 KB` / `8.3 KB`) | Amplía `fieldOf()` a `111+` comandos `ADR 0030`, conecta `COMMAND_SHORTCUTS` y `Pin to Quick Access`. | `< 14 KB` / `< 12 KB` | `G2`: guarda contextual `needsStep` para `spend`/`delete`. |
| `src/styles/designer-contextual.css` + `designer-responsive.css` | Nuevos CSS (no inflar `designer.css` `27.1 KB` ni `tool-dock.css` `26.1 KB`) | Estilos de tira contextual, sub-barra, `@container stage`, `ThumbQuickRail`, *Bottom Sheet* (`100dvh`, `>= 44px`) y `Chat \| Board`. | `< 10 KB` c/u | 100% tokens de `tokens.css` y `accents.css` ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)); medidas UI en `rem` (`scripts/px-to-rem.mjs --check` / `css-units`, cero `px >= 2` fuera de `CANVAS_SEL`). |

### Verificación mínima exigida al implementar
1. `npm run typecheck`, `npm test` y `node scripts/check-all.mjs` (todos los archivos `< 30 KB`, `G1`/`G2`/`F1` verdes).
2. E2E multi-dispositivo: **PC (`1440×900` / `1280×720`)** con `Transform` + `Conversation` abiertos verificando `ToolDock` 100% dentro de `.stage` y `ContextualActionStrip` oculto en drag; **Tablet (`820×1180`)** con espejado Zurdo/Diestro y targets `>= 44px`; **Móvil (`390×844` / `320×568`)** con lienzo libre `>= 75%`, tabs `Chat | Board` en `Studio` y ciclado `peek/half/full` sin arrastre (`WCAG 2.2 2.5.7`).
