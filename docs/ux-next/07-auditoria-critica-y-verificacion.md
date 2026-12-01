# 07 — Auditoría Crítica Adversarial, Verificación Cruzada y Plan de Ejecución

> **Rol:** Cruce adversarial independiente de la evidencia de [01](01-estado-actual-y-motor.md), [02](02-benchmark-ia-y-modulares.md), [03](03-benchmark-suites-pro-y-tactil.md), [04](04-principios-transversales-y-multidispositivo.md), [05](05-propuesta-designer-y-sistema-contextual.md), [06](06-propuesta-modos-foto-video-audio.md), las 10 capturas reales en `capturas/` y los 2 prototipos HTML en `mockups/` frente al código y contratos reales de `task/ux-next` (`main` `78e784f8`).
>
> **Regla aplicada:** Cero confianza ciega en un solo agente; cada afirmación se contrastó con dos pasadas independientes (verificación de hechos + auditoría de contratos, seguridad, CSS y pruebas de regresión).

---

## 1. Matriz de verificación cruzada y hallazgos detectados

| Entregable | Tamaño (`< 30 KB`) | Enlaces / CDNs / Rutas | Resultado de auditoría cruzada |
|---|---:|---|---|
| [01-estado-actual-y-motor.md](01-estado-actual-y-motor.md) | 22.435 B | 135/135 OK · 10/10 capturas · 0 absolutas | **Aprobado.** Citas `archivo:línea` y dimensiones reales `.webp` verificadas (incluye la aclaración de que `10-studio-movil-390x844-aplastado.webp` se guardó a `830×902`, válida para el fallo de `StudioBoard` sobre `760px`). |
| [02-benchmark-ia-y-modulares.md](02-benchmark-ia-y-modulares.md) | 25.944 B | 24/24 OK · 0 absolutas | **Aprobado con nota.** L62 cita «86+ comandos» y L8 omite `System`/`Original` al resumir bases; manda el inventario exacto de [01](01-estado-actual-y-motor.md) (`111` comandos en ADR 0030 y `19` módulos `*commands.ts`; bases `System/Atlas/Grafito/Claro/Blanco/Original`). |
| [03-benchmark-suites-pro-y-tactil.md](03-benchmark-suites-pro-y-tactil.md) | 24.258 B | 16/16 OK · 0 absolutas | **Aprobado.** R1–R13 alineados con el motor real (`exactRebuild.ts`, `ZoomPill`, `PanelModuleCard`). L187 fija correctamente el *clamp* de paneles flotantes solo en render. |
| [04-principios-transversales-y-multidispositivo.md](04-principios-transversales-y-multidispositivo.md) | 22.863 B | Rutas verificadas · 0 absolutas | **Aprobado con 3 correcciones vinculantes** (detalladas abajo): `clampAllFloating` (L159), estado real de `CommandPalette` (L138) y `inset: -6px` (L118). |
| [05-propuesta-designer-y-sistema-contextual.md](05-propuesta-designer-y-sistema-contextual.md) | 19.620 B | 41/41 OK · 0 absolutas | **Aprobado tras corrección.** Citas exactas en `src/`; se corrigió `inset: -6px` → `-0.375rem` para cumplir `scripts/px-to-rem.mjs --check`. |
| [06-propuesta-modos-foto-video-audio.md](06-propuesta-modos-foto-video-audio.md) | 22.439 B | 42/42 OK · 0 absolutas | **Aprobado con 1 ajuste menor.** Citas verificadas (`developTypes.ts`, `officialLimits.ts`, `nanogptAudio.ts`, `ops.ts`); nota menor: `applyPlanStyle` vive en `src/engine/continuity.ts:98-101` (no `:103`). |
| [prototipo-adaptativo-dispositivos.html](mockups/prototipo-adaptativo-dispositivos.html) | 25.887 B | 0 CDNs · JS parse OK · 0 absolutas | **Aprobado tras corrección.** La auditoría detectó un ciclo CSS real en L8 (`--bk:var(--bk);--bk2:var(--bk2)` que borraba todos los bordes); corregido a `--bk:1px solid var(--k);--bk2:1px solid var(--k2)`. |
| [prototipo-personas-multimodal.html](mockups/prototipo-personas-multimodal.html) | 25.987 B | 0 CDNs · JS parse OK · 0 absolutas | **Aprobado.** Sin ciclos CSS, sin CDNs, `0 px` de cajón temporal en `Diseño`/`Foto`, Curva 2D + Histograma, DoP + `Escenas ↔ Pistas` y Onda + `Beat Sync` + 3 carriles funcionales. |

### Contradicciones y trampas técnicas resueltas antes de escribir código

1. **`clampAllFloating` prohibido en render ([04](04-principios-transversales-y-multidispositivo.md) L159 vs. [03](03-benchmark-suites-pro-y-tactil.md) L187):** `04` propone proteger el redimensionado con `clampAllFloating`, pero esa función muta el layout guardado y está **explícitamente prohibida** en [tests/right-panel-fixes.test.ts:99](../../tests/right-panel-fixes.test.ts#L99) (`expect(layersPanel).not.toContain('clampAllFloating')`). **Contrato vinculante:** usar siempre `clampFloatingRect` en tiempo de render ([LayersPanel.tsx:326](../../src/components/designer/LayersPanel.tsx#L326)).
2. **Estado real de `CommandPalette` ([04](04-principios-transversales-y-multidispositivo.md) L138 vs. código real):** `04` asume `111+` comandos y `COMMAND_SHORTCUTS` ya activos. En realidad, [commandPaletteModel.ts:71](../../src/components/shell/commandPaletteModel.ts#L71) exporta `COMMAND_SHORTCUTS = {}` vacío y `fieldsOf()` descarta `32` comandos complejos (`79/111` visibles). **Contrato vinculante:** implementar el plan de [05](05-propuesta-designer-y-sistema-contextual.md) (ampliar `fieldOf()` y conectar `src/engine/shortcuts.ts`).
3. **Unidades CSS obligatorias (`scripts/px-to-rem.mjs --check`):** el check `css-units` de `check-all.mjs` falla ante cualquier longitud `px >= 2` en CSS de interfaz fuera de `CANVAS_SEL`. Cualquier regla nueva (incluidos `inset: -0.375rem`, `top: 0.75rem`, `--control-h: 2.75rem`) **debe escribirse en `rem`**, nunca en `px` como sugería `04` L118 (`-6px`).
4. **Reconciliación de `TopBar` entre [05](05-propuesta-designer-y-sistema-contextual.md) y [06](06-propuesta-modos-foto-video-audio.md):** para evitar desbordar la barra superior al sumar el conmutador de Personas (`Design · Photo · Video · Audio`) junto a `Document ▾`, `Undo/Redo`, `Save`, `Quick Access`, `Export`, `[◫]` y `[☰]`:
   - **PC (`>= 1280px`):** segmentado completo `Design · Photo · Video · Audio` centrado + `Export` + `[◫]` + `[☰]`.
   - **Tablet (`768–1180px`):** píldora compacta con icono + nombre de la Persona activa (despliega las 4 en 1 toque), preservando `>= 82%` de lienzo.
   - **Móvil (`320–480px`):** `TopBar` estricta de 1 fila (`2.75rem`): `[☰] [Doc ▾] [↶] [↷] [Export]`; el cambio de Persona vive en la cabecera de `[Doc ▾]` y `[☰]`, garantizando **`>= 75%` de lienzo libre** sin segunda fila.
5. **Unificación de `Crop (C)` entre `Design` y `Photo`:** un único comando `photo.crop.set` ([ADR 0030](../decisions/0030-nucleo-de-comandos.md)) con `cropRect` no destructivo en `Stage`, accesible desde `Photo` (herramienta inicial) y desde el grupo *Reglas y Precisión* de `Design`.

---

## 2. Auditoría contra las 6 prioridades críticas y las 4 reglas de identidad

### 2.1 Las 6 prioridades críticas (en orden estricto)

1. **Prioridad 1 — Seguridad de datos críticos del usuario ([ADR 0001](../decisions/0001-proteger-datos.md), [ADR 0022](../decisions/0022-guardado-local-first-sin-bloqueo.md)):**
   - **Bloqueante previo (Ola 0):** la captura [04-designer-26-tools-planos.webp](capturas/04-designer-26-tools-planos.webp) confirma `• Save error` en sandbox fresco por el fallo preexistente en `main` `HTTP 400 /x/store/v2/commit` ([src/lib/disk.ts:203-205](../../src/lib/disk.ts#L203-L205) / [server/sqlite/store-b.js](../../server/sqlite/store-b.js), donde se exige `delta.full`) más la carrera de `unlink` en [tests/external-cli-uploads.test.ts:93](../../tests/external-cli-uploads.test.ts#L93). **No se debe desplegar UX-Next sin cerrar antes este bug y mantener intactos los 15 tests de `check-protected.mjs`.**
   - **Aislamiento de preferencias:** `uiDensity`, `handedness`, `workspacePresets` y `QuickAccess` se guardan exclusivamente en `localStorage` (`< 2 KB`), fuera de `server/sqlite/*` y de la persistencia protegida.
   - **Medios inmutables:** originales RAW/EXR, fotos, clips de video y audio se direccionan por `sourceHash` / `assetId`; los ajustes (`Develop`, `Crop`, `Curves 2D`, `VideoSequence`, `AudioMix`) guardan solo recetas JSON no destructivas.

2. **Prioridad 2 — Seguridad de claves API y gasto autorizado ([ADR 0004](../decisions/0004-coste-maximo.md), [ADR 0021](../decisions/0021-esquema-derivado-sin-envio.md)):**
   - **Cero secretos expuestos:** ninguna clave cruza a nodos, puertos, `localStorage` ni `docs/` (`check-safeguards.mjs`).
   - **Frontera explícita `$0` vs. pago:** toda herramienta local (`Crop`, `1-Tap Auto-Develop`, `Curves 2D`, `Histogram`, `Soft-Proof ICC`, `extract_frame`, `join_clips`, `Beat Sync`, `-14 LUFS`, `Voice Isolate`) garantiza `0` llamadas de red y muestra `Free`.
   - **Puerta de gasto obligatoria:** toda operación `spend` (`remove_object`, `edit_region`, `remove_bg`, `relight`, `upscale`, `reframe`, `video.shot.generate`, `audio.generate`, `audio.transcribe_subs`) exige `CostTag` + `SpendConfirm` previo, esquema oficial verificado (`check-paid-send.mjs`, `check-budget-verdict.mjs`) y, en lotes de `Library`, **una sola confirmación agregada `N × unidad`** antes de disparar.

3. **Prioridad 3 — Flujo UX seguro y óptimo:**
   - **Cero callejones ni falsas promesas:** desaparecen los 4 botones `soon` muertos (`toolboxModel.ts:34-35`), el botón lime engañoso `Generate n/a` (`SendDirect.tsx` + `ui.css`), los párrafos contradictorios de `ToolHelp.tsx` y el nombre duplicado `"Control center"` (`TopBarHub.tsx:123` vs `ComposerOptions.tsx:63`).
   - **Salida determinista y retorno seguro:** `Esc` retrocede un nivel sin ensuciar `Undo`; `Done ×` cierra sub-modos; `← Volver` devuelve al origen tras saltar entre `Home`, `Studio`, `Library`, `Design`, `Photo`, `Video` y `Audio`.
   - **`Simple Mode ↔ Studio Mode` sin trampas:** 100% presentacional; jamás bloquea ni degrada capas `FX`, `RAW/EXR` o vectores.

4. **Prioridad 4 — Flujo GUI seguro y óptimo:**
   - **Controles únicos y accesibles:** `check-gui.mjs` (`G1`: cero `type="range"` fuera de `src/components/ui/primitives.tsx`, incluso para los sliders verticales de `ThumbQuickRail.tsx`; `G2`: cero `confirm()/alert()/prompt()` nativos).
   - **Preservación de funciones (`check-functions.mjs` `F1`):** solo dos cambios alteran etiquetas existentes (retirar los 4 `soon` y renombrar `"Control center"` → `"Studio menu"` / `"Prompt options"`); requieren aprobación del usuario y `node scripts/check-functions.mjs --update`.
   - **Estabilidad espacial y táctil:** `ToolDock` y `ContextualActionStrip` montados dentro de `.stage` (`@container stage`, fin de la expulsión por el inspector); `Brush > Settings` sin cortes verticales; en móvil `100dvh` con `>= 75%` libre, targets `>= 2.75rem` (`44px`) y ciclado de *Bottom Sheet* por toque (`WCAG 2.2 2.5.7`).

5. **Prioridad 5 — Compatibilidad futura ([ADR 0030](../decisions/0030-nucleo-de-comandos.md), [ADR 0031](../decisions/0031-nucleo-de-nodos.md)):**
   - Todo verbo de `Design`, `Photo`, `Video` y `Audio` entra por el registro único de `ADR 0030` (`photo.*`, `video.*`, `audio.*`) con `available(ctx)` y `openHistoryGroup` (1 paso atómico de `Undo`), reutilizable sin cambios desde UI, `Ctrl+K`, agente IA, CLI externo (`ogs`) y futuro MCP.
   - Los descriptores `develop.node.ts`, `sequence.node.ts`, `audiomix.node.ts` y las extensiones de `video.node.ts`/`audio.node.ts` leen y escriben el mismo modelo que las Personas sin duplicar estado (`check-node-descriptors.mjs`, `check-graph-writes.mjs`).

6. **Prioridad 6 — Escalabilidad en sesiones largas (contrato anti-degradación):**
   - **`0 px / 0 Hz` en estático:** en `Design` y `Photo`, el cajón temporal (`Timeline`/`Waveform`) **no existe en el DOM** y no mantiene ningún `AudioContext`, `requestAnimationFrame` ni listener de ventana activo.
   - **Cierre verificable de recursos:** al salir de `Audio` o `Video` hacia `Design`/`Photo`, el `AudioContext` se suspende/cierra (`state !== 'running'`) y los Workers de picos/beats se detienen.
   - **Muestreo acotado:** el Histograma de `Photo` muestrea solo una miniatura `<= 256 px` y **únicamente mientras el módulo está expandido y visible**; el redimensionado de ventana aplica `clampFloatingRect` en render sin escribir al store.

### 2.2 Verificación de las 4 reglas de identidad y diseño

- **Cohesivo, no fusionado (`cohesive-not-merged`):** un solo Shell, `PanelRail`, `InlineControls`, `ADR 0030` y `assetId` debajo; 4 Personas diferenciadas arriba con módulos lazy en `src/components/{photo,video,audio}/` y `0 px` de timeline en estático. **Cumple.**
- **Estilo propio, no copias (`own-style-not-copies`, `ADR 0024`):** bases neutras de OGS (`Atlas`/`Grafito`/`Claro`/`Blanco`), marco tranquilo (`--active-bg` neutro, `--accent` reservado a acción primaria, selección, progreso y *Dirty-Pin*), `card-s/m/l` y acentos discretos `--type-image/video/audio`. Verificado en ambos prototipos HTML. **Cumple.**
- **Opciones contextuales sin frases explicativas (`contextual-options-no-explanations`):** `ToolHelp.tsx` pasa a `false` por defecto; `PropertiesModule` y `PressureReadout` pasan a contadores/datos vivos; todo cambio respecto al default queda anclado y visible con **Dirty-Pin** (`2px` `--accent` + reset `Alt+Clic`/doble clic). **Cumple.**
- **Orden nuclear en `Designer`:** **`Size → Opacity → Color (+ Texture)`** fijado sin scroll en `QuickSettings.tsx` y en la fila superior de `BrushSettings.tsx`, acompañado del `ContextualActionStrip` junto al objeto para `Vector`, `Texto`, `Foto` y `Grupo`. **Cumple.**

---

## 3. Mapa de riesgo de tamaños en `src/` y `server/` (`check-sizes.mjs`, tope 30 KB)

`scripts/check-sizes.mjs` impone un tope estricto de **`30.000 B`** (`WARN_BYTES = 27.000 B`) y congela sin crecimiento posible los 3 archivos heredados de [scripts/size-baseline.json](../../scripts/size-baseline.json). Cualquier implementación de UX-Next **debe extraer submódulos nuevos** en lugar de añadir código a los archivos de esta tabla:

| Archivo real | Bytes hoy | % del tope | Regla obligatoria al implementar UX-Next |
|---|---:|---:|---|
| [src/styles/shell.css](../../src/styles/shell.css) | 41.272 B | Baseline congelado | **Prohibido sumar 1 solo byte.** Todo CSS de móvil (`Sidebar` a `0px`) o `TopBar` nueva va en `src/styles/designer-responsive.css` o `shell-responsive.css`. |
| [src/engine/design/raster.ts](../../src/engine/design/raster.ts) | 29.997 B | 100,0% (a 3 B) | No tocar para `Photo`: crear `src/engine/photo/autoDevelop.ts` y `src/engine/photo/crop.ts`. |
| [src/components/node/NodeWorkspace.tsx](../../src/components/node/NodeWorkspace.tsx) | 29.966 B | 99,9% (a 34 B) | Cero lógica de Personas aquí; exponer nodos vía `src/engine/nodecore/types/*.node.ts`. |
| [src/engine/design/actions.ts](../../src/engine/design/actions.ts) | 29.690 B | 99,0% | Extraer acciones de `Crop`, `Develop` y `Curves 2D` en `src/engine/photo/actions.ts`. |
| [src/engine/design/render.ts](../../src/engine/design/render.ts) | 29.384 B | 97,9% | Delegar render de `cropRect` y cortinilla *Antes/Después* a un helper dedicado. |
| [src/styles/node.css](../../src/styles/node.css) | 29.164 B | 97,2% | Estilos de nodos de Video/Audio en hoja aparte (`node-media.css`). |
| [src/engine/types.ts](../../src/engine/types.ts) | 29.054 B | 96,8% | Declarar tipos nuevos en `src/engine/photo/types.ts`, `video/types.ts`, `audio/types.ts` y reexportar si hace falta. |
| [src/components/composer/MediaControls.tsx](../../src/components/composer/MediaControls.tsx) | 28.660 B | 95,5% | Extraer selector DoP Camera y sub-píldoras `Voice · Music · SFX` a `src/components/video/` y `src/components/audio/`. |
| [src/styles/designer-connected.css](../../src/styles/designer-connected.css) | 28.563 B | 95,2% | Solo retirar/corregir el recorte de `.opt-choice`; todo estilo nuevo va a `designer-contextual.css`. |
| [src/components/composer/Composer.tsx](../../src/components/composer/Composer.tsx) | 28.503 B | 95,0% | No inflar; las entradas `/` y `@` nuevas se montan como submódulo independiente. |
| [server/sqlite/store-b.js](../../server/sqlite/store-b.js) | 27.243 B | 90,8% | Archivo protegido (`check-protected.mjs`); tocar en Ola 0 solo lo mínimo para el fix de `delta.full`. |
| [src/styles/designer.css](../../src/styles/designer.css) | 27.132 B | 90,4% | Reemplazar la línea `:5` (`45vh+45vh`) y mover todo el responsive nuevo a `designer-responsive.css`. |
| [src/styles/tool-dock.css](../../src/styles/tool-dock.css) | 26.134 B | 87,1% | Corregir `:110` (`height: 2.25rem`) y mover tira contextual / sub-barra a `designer-contextual.css`. |
| [src/components/designer/ToolDock.tsx](../../src/components/designer/ToolDock.tsx) | 25.913 B | 86,4% | Extraer `ToolsPopover.tsx`, `ContextualActionStrip.tsx` y `VectorEditSubBar.tsx` para bajar `ToolDock.tsx` bajo `22 KB`. |
| [src/components/designer/PathNodes.tsx](../../src/components/designer/PathNodes.tsx) | 25.861 B | 86,2% | Mantener estable; el control modal de edición vive en `VectorEditSubBar.tsx` (`< 7 KB`). |

---

## 4. Matriz de Impacto vs. Esfuerzo

| Iniciativa | Impacto UX/Seguridad | Esfuerzo | Riesgo técnico | Prioridad / Ola |
|---|---|---|---|---|
| **Fix persistencia `HTTP 400 /x/store/v2/commit` + carrera `unlink`** | Crítico (P1 datos) | Bajo–Medio | Alto (protegido) | **Ola 0 (Bloqueante)** |
| **Correcciones rápidas empíricas:** popover `Auto` (`AgentControls.tsx:162`), `.is-blocked` en `Create → Audio`, `Music` → `Audio` (`AgentModelControls.tsx:18`), `Export…` en `DocumentMenu`, fin del doble `"Control center"` | Muy alto | Bajo | Bajo (`F1` `--update`) | **Ola 0** |
| **Reforma `Designer`:** `ContextualActionStrip`, `ToolsPopover` sin 4 `soon`, `VectorEditSubBar`, orden `Size→Opacity→Color`, fix `Brush > Settings`, `ToolDock` dentro de `.stage`, *Dirty-Pin* y cero texto relleno | Muy alto | Medio | Medio (extraer CSS/TSX) | **Ola 1** |
| **Ergonomía adaptativa (Móvil + Tablet + Personalización):** `100dvh` (`>= 75%`), `MobileBottomSheet`, `Studio` `Chat \| Board`, `Home` `390px`, Tablet Zurdo/Diestro + `ThumbQuickRail`, `Simple ↔ Studio`, presets y `Ctrl+K` `111+` | Muy alto | Medio | Medio (`rem`, `G1`) | **Ola 2** |
| **Persona `Photo`:** selector de Personas (`0 px` timeline), `Crop (C)`, `Develop` en todo raster 8/16/32-bit, `1-Tap Auto-Develop`, `Antes \| Después (\)`, Curva 2D + Histograma vivo, retoque IA en lienzo y lote | Muy alto | Medio | Bajo–Medio (motor listo) | **Ola 3** |
| **Persona `Video`:** *Shot Director* (DoP + *Mix* + `First ↔ Last` bajo `officialLimits.ts`), `Escenas ↔ Pistas`, `Compound Clips` vivos de `Design` y export `join_clips` / WebCodecs | Alto | Alto | Medio–Alto (sync/perf) | **Ola 4** |
| **Persona `Audio` + Nodos `ADR 0031`:** Onda WebAudio + `Trim/Fade` + `-14 LUFS`, `Beat Sync` local (`$0`), `Voice Isolate`, `Transcribe → Subs`, 3 carriles (`Auto-Ducking`) y `develop/sequence/audiomix.node.ts` | Alto | Alto | Medio (WebAudio/Workers) | **Ola 5** |

---

## 5. Plan Maestro de Ejecución en Olas Verificables

Cada ola corre en su propio worktree aislado (`git worktree add ../ogs-ux-ola-N -b task/ux-ola-N`), se prueba exclusivamente en `npm run dev:sandbox` (puerto `5183`, cero llamadas de pago sin techo aprobado) y se cierra solo cuando pasan `npm run typecheck`, `npm test`, `node scripts/check-all.mjs` (**22/22 PASS**) y verificación visual/E2E real.

### Ola 0 — Blindaje de Datos y Saneamiento de Fricciones Críticas (Prerrequisito)
- **Alcance:** (1) Corregir `HTTP 400 /x/store/v2/commit` (`Disk copy pending`) y la carrera de `unlink` en `tests/external-cli-uploads.test.ts:93`; (2) corregir alineación del popover `Auto` (`AgentControls.tsx:162`); (3) añadir estado atenuado `.is-blocked` en `ui.css` y sustituir el callejón muerto de `Create → Audio` por `Voice · Music · SFX` conectado a `nanogptAudio.ts` + importación local `$0`; (4) renombrar `Music` → `Audio` (`AgentModelControls.tsx:18`); (5) devolver `Export…` a `DocumentMenu.tsx` + píldora en `TopBar` y desambiguar `"Control center"` → `"Studio menu"` / `"Prompt options"`.
- **Puerta de salida:** 15/15 tests de `check-protected.mjs` en verde sin `• Save error` en sandbox limpio; `check-functions.mjs --update` aprobado; `22/22` en `check-all.mjs`.

### Ola 1 — `Designer` Contextual, Limpio y de Geometría Estable
- **Alcance:** `ContextualActionStrip.tsx` (`12px` AABB, auto-hide en drag, `Pin`), `ToolsPopover.tsx` (4 grupos sin 4 `soon`), `VectorEditSubBar.tsx`, orden sagrado `Size → Opacity → Color (+ Texture)` en `QuickSettings.tsx`, reparación de `BrushSettings.tsx`/`BrushTipShape.tsx`, `ToolHelp` en `false` por defecto, secciones `+` + `DirtyPinField.tsx` en `PropertiesModule.tsx`, y `ToolDock` montado dentro de `.stage` (`@container stage`, fin del empuje al ensanchar `Transform` o `Conversation`).
- **Puerta de salida:** E2E en `1440×900` y `830×902` verificando `ToolDock` 100% visible con `Transform` + `Conversation` abiertos, `Brush > Settings` sin truncado, `Esc` sin ensuciar `Undo`, todos los archivos `< 30 KB` y `css-units` en `rem` verde.

### Ola 2 — Ergonomía Multi-dispositivo (Móvil · Tablet) y «Tu Estudio a Medida»
- **Alcance:** `Simple Mode ↔ Studio Mode` (100% presentacional), `workspacePresets.ts` por tier, `QuickAccessBar.tsx`, `CommandPalette` ampliado a `111+` comandos `ADR 0030` con `COMMAND_SHORTCUTS` sincronizado, Tablet (`820×1180`: Zurdo/Diestro en 1 toque, `ThumbQuickRail.tsx` sobre `InlineSlider`, gestos 2/3 dedos y rechazo de palma) y Móvil (`390×844` / `320×568`: fin de `45vh+45vh`, `.stage` a `100dvh` con `>= 75%` libre, `MobileBottomSheet.tsx` `peek/half/full` sin drag obligatorio, `Home` sin colisiones y `Studio` con pestañas `Chat | Board`).
- **Puerta de salida:** E2E en `820×1180`, `390×844` y `320×568` midiendo área libre de `.stage >= 75%`, cajas táctiles `>= 44×44px` y cero capas bloqueadas al alternar `Simple ↔ Studio`; `G1`/`G2` limpios.

### Ola 3 — Persona `Photo` (Revelado Universal, Curva 2D, `Crop` e IA en Lienzo)
- **Alcance:** conmutador de Personas en `TopBar` (reconciliado por viewport; `0 px` timeline), `Crop & Straighten (C)` no destructivo, `DevelopLayerFields` extendido a todo raster 8/16/32-bit, `1-Tap Auto-Develop` local (`$0`), cortinilla `Antes | Después (\)`, Curva 2D interactiva sobre `fx/defs.ts` + Histograma RGB vivo (`<= 256 px`, inactivo al plegarse), retoque IA en lienzo (`remove_object`, `edit_region`, `remove_bg`, `relight`, `upscale`, `reframe` con `CostTag` + `SpendConfirm`) y lote desde `Library` (1 sola `SpendConfirm` si hay IA).
- **Puerta de salida:** E2E revelando JPEG + Curva 2D + `Crop` + `Antes|Después` con 0 peticiones de red en local, 1 paso de `Undo` por acción y `0` nodos de timeline en DOM.

### Ola 4 — Persona `Video` (*Shot Director*, `Escenas ↔ Pistas` y `Compound Clips`)
- **Alcance:** selector visual DoP Camera + *Mix* alineado a `realism.ts`/`continuity.ts`, ranuras `First Frame ↔ Last Frame` conectadas a `video.node.ts` / `InputSlots` / `officialLimits.ts`, cajón inferior `Tira de Escenas (Storyboard/Backlot)` ↔ `Expandir pistas` (`V1..Vn`, `T1`, `A1..An`, `Split (S)`, `Trim`, `Speed Ramp`), `Compound Clips` vivos de `Design` por `docId`, comandos `video.*` (`ADR 0030`) y exportación local asistida (`join_clips` / WebCodecs).
- **Puerta de salida:** E2E con 3 planos + 1 `Compound Clip` vivo (editar en `Design` actualiza el fotograma en `Video`), alternancia `Escenas ↔ Pistas` sin pérdida de estado y desmontaje total (`0 px / 0 Hz`) al volver a `Design`/`Photo`.

### Ola 5 — Persona `Audio` (WebAudio, `Beat Sync`, 3 Carriles) y Nodos `ADR 0031`
- **Alcance:** editor WebAudio en Worker (`Onda` / `Espectrograma + EQ Pro`, `Trim`, `Fade In/Out`, ganancia `dB`, `-14 LUFS`), `Beat Sync` local (`$0`) con `Snap cuts to beats`, `Voice Isolate` local, `Transcribe → Subtítulos`, mezclador 3 carriles (`Voz · Música Auto-Ducking · SFX`), comandos `audio.*` y descriptores `develop.node.ts`, `sequence.node.ts` y `audiomix.node.ts` en `nodecore`.
- **Puerta de salida:** prueba automatizada verificando `Beat Sync` `$0`, `Auto-Ducking`, cierre efectivo de `AudioContext` al volver a `Design`, `check-node-descriptors.mjs` + `check-commands.mjs` + `check-paid-send.mjs` y `22/22` checks en verde.
