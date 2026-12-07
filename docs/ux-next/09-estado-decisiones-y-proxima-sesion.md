# 09 · Estado de sesión, decisiones, ambigüedades y hoja de ruta (2026-12-06)

> **Propósito:** registro fiel y completo del cierre de sesión sobre `task/ux-f1` (`c4a9ff7f`, base `main` `932db11a`, sin fusionar) para arrancar la próxima sesión sin perder matices. Separa explícitamente **lo aprobado**, **lo desaprobado**, **los errores reales confirmados (Bloque A)**, **las ambigüedades abiertas sin decidir (Bloque B)**, **las propuestas por probar** y **la hoja de ruta perfilada**.
>
> **Regla de rigor:** ninguna dirección del **Bloque B** queda cerrada aquí. La consulta de arquitectura solicitada con **Opus** (`claude-opus-5-5-medium`) devolvió `429 RESOURCE_EXHAUSTED` (reinicio de cuota pendiente) el 2026-12-06; se realizó un **cotejo Pareto 80/20 con Neon** (`gemini-4-neon-high`, tablero #126) cuyas coincidencias y matices quedan integrados abajo, manteniendo la segunda opinión de Opus pendiente para la próxima sesión.

**Referencias vivas relacionadas:** [08-matriz-cierre-37.md](08-matriz-cierre-37.md) · [081-2026-12-W49-ux-f1.md](../history/081-2026-12-W49-ux-f1.md) · [pendientes-gui.md](../pendientes-gui.md) · [pendientes.md](../pendientes.md) · [pendientes-designer.md](../pendientes-designer.md) · [ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md).

---

## 0. Pulso actual y auditorías de esta sesión (`task/ux-f1`)

1. **Poda ADR 0024 (`2a96e0b4`, `c5fac66d`):** retirada de `DesignerPersonaBar`, `Design|Photo` y `Simple|Studio`; TopBar minimalista (`4c8c7027`); `Live crop (C)` unificado en `Transform & Page` + tira contextual + hoja móvil; `Photo Develop` arriba del todo en `PropertiesModule`; `Before / After (\)` en cabecera de `DevelopPanel`. Verificado visualmente en `dev:sandbox` (`1440×900` y `390×844`, `0` errores de consola).
2. **Endurecimiento tras GPT + Terra + Neon ciego (`85e38344`):** `!e.repeat` en `C`/`\`, salida segura de `Before / After` incluso en capas bloqueadas o sin `develop`, aislamiento total de `EmbeddedDesigner` (`!board`), protección de `<input>`/`<textarea>` e IME en `CropOverlay`, y apertura de `MobileBottomSheet` en móviles (`≤ 768 px`).
3. **Cierre documental y batería global (`f96abdda`, auditoría Hydrogen):** `npm test` global en verde (`817/822` archivos, `5.806` PASS, `0` fallidos, `0` errores), `README.md` y mapas regenerados (`123` contratos), ficha `081`.
4. **Fixes de raíz tras ataque adversarial de Sonnet (`64` tests) + revisión breve de Opus (`c4a9ff7f`):** `resolveMutableLayer` en `develop.commands.ts`, guarda `Number.isFinite` en `developEngine.ts`, helper compartido `pickTool.ts` (`ThumbQuickRail` + `ToolDock`), WAV `0xFFFE` PCM16 en `audioTrim.ts`, `cropCanvas` con origen negativo, y nota arquitectónica en [pendientes-designer.md](../pendientes-designer.md). En `c4a9ff7f`: `check-all.mjs` **22/22 PASS** y **11/11 suites tocadas (`90/90` tests PASS)**.
5. **Auditoría KISS de Sonnet (`#123`):** identificó mejoras de higiene opcionales (unificar `designerOverlay`, simplificar `rec` en `inspectDevelopLayer`, deuda diferida cerca de `30 KB`).
6. **Prueba en vivo del usuario en `dev:sandbox` (`127.0.0.1:5183`) + cotejo Pareto 80/20 con Neon (`#126`):** origen de los **Bloques A y B** detallados abajo.

---

## 1. Decisiones aprobadas y consolidadas (base firme)

- **Identidad visual y calma en TopBar ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)):** mantener una barra superior minimalista y serena; no añadir modos cosméticos (`Design|Photo`, `Simple|Studio`) ni botones redundantes en la TopBar.
- **Unificación de controles de fotografía y recorte:** un solo **`Live crop (C)`** en `Transform & Page` + tira contextual + hoja móvil; **`Before / After (\)`** dentro de `DevelopPanel`; **`Photo Develop` arriba del todo** en `PropertiesModule` accesible para cualquier capa ráster.
- **Integridad y aislamiento de estado (`85e38344`, `c4a9ff7f`):**
  - `EmbeddedDesigner` (`board`) queda estrictamente aislado del `Before / After` y de `ContextualActionStrip` del Designer completo.
  - Capas `locked`: permiten activar/salir de `Before / After` e inspeccionar ajustes (`designer.develop.inspect`), pero bloquean mutaciones (`enable`/`auto`/`reset`/`set`) con error explícito en `resolveMutableLayer`, y bloquean cambio a herramientas incompatibles mediante `pickTool.ts`.
  - No introducir nuevo estado efímero por lienzo dentro de `useStore.ui` global compartido (regla registrada en [pendientes-designer.md](../pendientes-designer.md)).
- **Regla explícita sobre `ExportPanel` ([pendientes.md](../pendientes.md)):** el usuario diseñará su propio panel de exportación; queda prohibido rediseñar o partir `ExportPanel` por cuenta propia antes de recibir su maqueta/criterio.
- **Disciplina de trabajo:** no fusionar `task/ux-f1` en `main` (`ogs-merge`) ni hacer `git push` sin confirmación explícita; no tocar `data/` real ni proveedores de pago sin techo aprobado; `<= 30 KB` por archivo ([ADR 0008](../decisions/0008-limite-de-tamano-en-codigo.md)).

---

## 2. Desaprobado o descartado explícitamente (NO reintroducir)

- **Barra de personas/modos en TopBar (`DesignerPersonaBar`, switches `Design|Photo` / `Simple|Studio`):** podada por duplicidad, ruido visual y ruptura de ADR 0024.
- **Sobreingeniería en helpers puros ya acotados:** guardas `NaN`/defensivas redundantes en `pageUnits.ts`, `bezierGeometry.ts` o `trimAndFadePcm`, y reescritura especulativa de `touchGestures.ts` (`F3`) sin hardware tablet real.
- **Bifurcar dos UIs de exportación paralelas (`Export` simplificado + `Export` avanzado) antes del diseño del usuario:** trabajo desechable hasta resolver el Bloque B4.
- **Precalcular `paintedBox` / `rasterPaintedBox` en cada render de `CanvasSize`:** escanea píxeles de buffers ráster y degrada el rendimiento en documentos grandes; debe calcularse **solo bajo demanda al hacer clic**.
- **Saturar los menús/chrome existentes con más piezas fijas:** no crear un tercer menú en TopBar ni añadir un 9.º módulo pesado al rail derecho por encima de ADR 0024.

---

## 3. Errores reales confirmados en código y UX — Bloque A (dirección 100 % clara)

> Todos verificados en código y contrastados con Neon (`#126`). Listos para ejecutarse en el arranque de la próxima sesión sobre `task/ux-f1`.

### A1 · `Fit page` y `Fit width` fallan en escritorio + carrera en `ZoomPill`
- **Evidencia:** `src/components/designer/fitView.ts:53-84`, `src/components/designer/ZoomPill.tsx:94-111`, `src/components/designer/LayersPanel.tsx:220-232`, `tests/fit-view.test.ts:19-25`, `tests/designer-audit-fixes.test.ts:65-85`.
- **Causas raíz exactas:**
  1. `fitWidthView` (`fitView.ts:71-84`) copia `symW = size.w - side * 2` de `fitView` (con `--layers-w: 320px` resta `356 × 2 = 712 px`). En escritorios típicos (`1280×800`, `1440×900`, `1920×1080`), cualquier lienzo horizontal (`16:9`, `3:2`, `4:3`) e incluso `1:1` (`≤ 1400 px`) ya está limitado por ancho en `fitView`: pulsar `Fit width` devuelve **0 % de cambio** y deja ~356 px muertos en el lado libre.
  2. `fitView.ts` no lee `document.documentElement.dataset.panelSide` (`LayersPanel.tsx:225`): cuando `panelSide === 'left'`, centrar en `size.w / 2` no compensa el panel izquierdo.
  3. **Bug latente en tablet dentro de `fitView` (`fitView.ts:62,67`):** cuando `symW < size.w * 0.35`, ya resta el panel una sola vez en `availW`, pero sigue centrando en `size.w / 2`, solapando parte del lienzo bajo el panel.
  4. **ZoomPill (`ZoomPill.tsx:100-110`):** solo vigila `view.zoom` (no `x`/`y`, de modo que tras hacer *pan* `Fit page` sigue marcado como activo) y tiene una carrera síncrona en línea 109 al leer `getStageViewSnapshot().view.zoom` **antes** de que `Stage` aplique el comando asíncrono (`dispatchStageCommand`). Además, `Ctrl+0` (`ogs:designer-fit`) y `NavigatorModule` no sincronizan `fitMode`.
  5. *(Nota paralela:* `Fit inside page` / `Fill page` en `AlignControls.tsx:70-71` y `ToolSettingsFields.tsx:115-116` solo aplican a **una sola capa ráster desbloqueada**, comportamiento distinto al zoom de vista.)*
- **Arreglo mínimo 80/20 (respetando contratos de tests):**
  - En `fitWidthView`: calcular `availW = Math.max(120, size.w - pad - side)` (cuando `panel > 0`) y `targetCenterX` en el hueco libre según `dataset.panelSide` (`right` → `(size.w - side + pad) / 2`, `left` → `(size.w + side - pad) / 2`), pasando `targetCenterX` a `rotatedOrigin(...)` para conservar exactitud con rotación/flip (`tests/designer-audit-fixes.test.ts:75-83`).
  - Corregir `targetCenterX` en el **fallback tablet** de `fitView` (`symW < size.w * 0.35`), **sin alterar** los márgenes simétricos de `fitView` en escritorio ancho que exige `tests/fit-view.test.ts:19-25` (y manteniendo intacto `!board` para `EmbeddedDesigner`).
  - En `ZoomPill`: rastrear `{ zoom, x, y }` para invalidar al hacer *pan* (`|Δzoom| > 0.005 || |Δx| > 1 || |Δy| > 1`) y eliminar la lectura prematura en línea 109, anclando al consumir `pendingFitRef` en el efecto.

### A2 · `Trim to content` ejecuta en silencio sin previsualización ni aviso
- **Evidencia:** `src/components/designer/CanvasSize.tsx:92`, `src/engine/design/canvasSize.ts:63-74`.
- **Problema:** ejecuta directo en 1 paso de `Ctrl+Z` pero sin mostrar tamaño destino, sin avisar de que recortó ni recordar `Ctrl+Z`; además, si ya coincide con el contenido (`canvasSize.ts:71`), devuelve `null` en completo silencio. En modo `inline` (`Transform & Page`) ni siquiera cierra un popover.
- **Arreglo mínimo 80/20:** extraer helper puro `measureTrimBox(doc)` en `canvasSize.ts` y evaluarlo **solo al primer clic** (nunca en render, por coste de `rasterPaintedBox`): si falla o no hay cambio → `toast(...)`; si cambia → confirmación inline ligera (`Trim to W×H px? [Trim] [Cancel]`, cumpliendo [ADR 0002](../decisions/0002-confirmaciones-de-la-app.md)) + `toast('Trimmed to W×H px · Ctrl+Z to undo', 'info')` al aplicar.

### A3 · Icono `<Crop />` engañoso en `Page & background`
- **Evidencia:** `src/components/designer/DocumentMenu.tsx:184`, `src/components/designer/CanvasSize.tsx:98`, `src/components/studio/EmbeddedFileMenu.tsx:36`, `src/components/designer/PanelRail.tsx:43`, `src/components/ui/icons.tsx:95,103`.
- **Problema:** usa `<Crop />` (idéntico a `Live crop`), pero `CanvasSize` no ofrece recorte interactivo.
- **Arreglo mínimo 80/20:** cambiar `<Crop />` por **`<Frame />`** en `DocumentMenu.tsx:184` y `CanvasSize.tsx:98` (`Frame` representa artboard/página mejor que `FileText`, ya usado para el menú `File` en `EmbeddedFileMenu.tsx:36`; mantener `<Crop />` en `PanelRail.tsx:43` para `Transform & Page` porque ahí sí vive `Live crop`). Impacto en `check-functions.mjs`: `0`.

### A4 · `Export…` duplicado y mal anclado espacialmente
- **Evidencia:** `src/components/designer/DocumentMenu.tsx:166-179`, `src/components/shell/TopBarHub.tsx:163-175`, `src/components/designer/DesignerWorkspace.tsx:82-85,132-142`, `tests/designer-side-toolbox.test.ts:143`, `tests/f1-designer-contextual.test.ts:162`, `src/components/studio/EmbeddedFileMenu.tsx:30-32`.
- **Problema:** `Export…` está en `Document ▾` (izquierda) y en `[☰•]` (derecha), y al abrirlo desde `Document ▾` el popover siempre se ancla a `.topbar-more-btn` (derecha) con flecha «Back to Control center».
- **Arreglo intermedio 80/20 (sin cerrar Bloque B ni tocar `ExportPanel`):** emitir `ogs:designer-export` con `{ detail: { source: 'document' | 'hub' } }`: si `source === 'document'`, anclar el `Popover` a `.topbar-doc-btn` (`align="start"`, sin `onBack` al Control Center); si viene de `hub` o `Ctrl+Shift+E`, mantener `.topbar-more-btn`. Deja intactos los tests acoplados hasta que el usuario cierre B4.

---

## 4. Ambigüedades y decisiones ABIERTAS — Bloque B (NO cerradas)

> Diagnóstico transversal acordado con Neon: estos 4 frentes nacen de mezclar **4 ámbitos distintos**: *(1) Archivo / E-S del documento*, *(2) Propiedades del documento*, *(3) Preferencias de interfaz (chrome) de Designer*, y *(4) Sesión y telemetría global multi-espacio*. Decidir dónde vive cada ámbito resuelve el 80 % de la fricción sin añadir botones a la TopBar. **Todo este bloque espera segunda opinión de Opus (cuando recupere cuota) y decisión explícita del usuario.**

### B1 · Las 3 últimas opciones de `Document ▾` (`Page & background`, `Color & Soft-Proof`, `Guides & rulers`)
- **Observación del usuario:** no se sienten tan relativas al documento inmediato (aunque tienen cierta lógica ahí); duda sobre dónde deberían ir.
- **Hechos en código (`DocumentMenu.tsx:183-201`):** no son un bloque homogéneo:
  - `Page & background`: propiedad del documento, **ya duplicada** en `Transform & Page` del panel lateral derecho (`PanelExtraModules.tsx:94`).
  - `Color & Soft-Proof`: propiedad del documento; el botón `Document` hoy refleja Soft-Proof/gamut activo (`<Eye>` + punto en `DocumentMenu.tsx:115-117`).
  - `Guides & rulers`: preferencia de **vista/overlay**, ya presente también en `NavigatorModule.tsx` y mediante `Shift+R`.
- **Trampas a evitar:** ocultar `Color & Soft-Proof` sin conservar dónde ver el estado de Soft-Proof/gamut, o dejar `Page & background` solo en el panel derecho si el usuario lo tiene colapsado.
- **Preguntas abiertas:** ¿`Document ▾` queda solo para Archivo/E-S (`New`, `Import`, `Save`, `Library`, `Export`), o conserva un subgrupo rotulado de *Setup de documento* (`Page`, `Color`) moviendo `Guides & rulers` a Vista/Settings?

### B2 · Cohesión de `[☰•]` (`TopBarHub.tsx:161-263`) vs. acciones de sesión
- **Observación del usuario:** `Rename`, `Pin`, `Archive session`, `Hide` y `Delete` se sienten coherentes juntas, mientras que todo lo de arriba (`Export…`, `Toolbar position`, `Zoom control`, `Connected`, `Session info & spending`, `Generations`, `Import from Chat`) se percibe mezclado. Plantea acercar las acciones de sesión a `Untitled session ▾`, sacar algunas opciones del panel, o agrupar en subsecciones claras dentro del mismo menú.
- **Restricción clave:** `TopBarHub.tsx` se comparte entre **Chat, Nodes, Designer y Studio** (`ADR 0024`), mientras `SessionSwitcher.tsx` (`Untitled session ▾`) ya concentra búsqueda, multiselección y `All sessions`.
- **Preguntas abiertas:**
  1. Si sacamos de `[☰•]` los 3 ítems exclusivos de Designer (`Export…`, `Toolbar position`, `Zoom control`), ¿el CRUD de la sesión actual (`Rename`, `Pin`, `Archive`, `Hide`, `Delete`, e incluso `Session info & spending`) vive mejor bajo subsecciones claramente tituladas dentro de `[☰•]` o en un bloque/submenú pegado a `SessionSwitcher` (sin sobrecargarlo)?
  2. ¿Dónde encaja mejor `Import from Chat` dentro de esa jerarquía?

### B3 · Settings generales del workspace (candidato: panel lateral derecho)
- **Observación del usuario:** hacen falta unos settings generales ordenados y nota que el panel lateral derecho ya va acumulando varios settings.
- **Hecho en código:** las preferencias de interfaz de Designer están hoy partidas en **3 sitios**: `TopBarHub.tsx:177-196` (`Toolbar position`, `Zoom control`), el **menú `…` ya existente en `PanelRail.tsx:213-273`** (`hoverPeek`, `panelSide`, `railSide`, `dockAll`, `restoreLayout` + `ViewToggles`), y `DocumentMenu.tsx:197` (`Guides & rulers`).
- **Trampas a evitar:** crear un 9.º módulo pesado en el rail derecho (satura ADR 0024) o mezclar preferencias locales del lienzo de Designer con los Settings globales de la app (apariencia, claves y proveedores).
- **Pregunta abierta:** ¿consolidamos el chrome de Designer (`Toolbar position`, `Zoom control`, lado/peek del panel, `Guides & rulers`) dentro del menú `…` del panel derecho (o un popover único de *Workspace settings* ahí), o en otra superficie dedicada?

### B4 · Relación `Save` / `Export` simplificado / `Export` avanzado / `Import`
- **Hecho en código:** `Save now (Ctrl+S)` guarda el estado local en OGS (sin archivo con extensión en Descargas); `Import…` **no** aparece en `DocumentMenu.tsx` (sí en `+` del compositor `ComposerOptions.tsx` y en `EmbeddedFileMenu.tsx:45`, y `tests/designer-side-toolbox.test.ts:140` hoy vigila que `Import` no se repita en `DesignerWorkspace`); `Export…` abre el `ExportPanel` completo (`278` líneas) en un popover de `350 px`.
- **Opciones/ambigüedades planteadas por el usuario (todas abiertas):**
  1. **`Document ▾` simplificado + panel derecho avanzado:** un Export rápido en el menú de documento (formato ej. PNG, nombre, qué exportar, desplegable con pocos perfiles básicos) y el `ExportPanel` full/avanzado en el panel lateral derecho.
  2. **`Save` con extensión en `Document ▾` + `Export` en el panel lateral:** para que cualquier persona reconozca cómo guardar un archivo con extensión como en otro software creativo, reservando `Export` para el flujo avanzado lateral.
  3. **Agrupar `Save`, `Export` e `Import` juntos** en el menú de archivo (eliminando la duplicación en `[☰•]`).
- **Dependencia dura:** esperar a que el usuario defina/maquete su `ExportPanel` antes de dividir o rediseñar el flujo de exportación.

---

## 5. Propuestas por probar (hipótesis / borradores, SIN aprobar)

- **Palanca Pareto B2+B3 (cotejo Neon `#126`):** retirar de `[☰•]` los 3 controles exclusivos de Designer y unificar ajustes de interfaz en el menú `…` existente de `PanelRail.tsx`, limpiando los 4 espacios a la vez sin añadir botones a la TopBar.
- **Paridad de entrada `Import image / SVG` en `Document ▾`:** evaluar si aporta claridad frente a mantenerlo solo en el `+` del compositor (`tests/designer-side-toolbox.test.ts:139-141`).
- **Micro-pack KISS opcional (auditoría Sonnet `#123`):**
  1. Sustituir los 2 flags booleanos `designerBeforeAfter` + `designerCropActive` en `store.ts` por un único campo discriminado `designerOverlay?: 'beforeAfter' | 'crop' | null` (hace imposible abrir ambos a la vez por construcción; requiere actualizar ~22 usos).
  2. Simplificar el objeto `rec` intermedio en `inspectDevelopLayer` (`src/engine/color/developEngine.ts:392-407`).
  3. Evaluar consolidar `designer-connected-2.css` en un módulo coherente.
- **Deuda técnica diferida (tocar solo al abrir cada área, ADR 0008):**
  - Liberar margen `< 30 KB` en `src/engine/design/raster.ts` (`29,96 KB`) y `src/engine/design/actions.ts` (`29,95 KB`).
  - Extraer `developSource.ts` de `src/engine/color/developEngine.ts` (`27,78 KB`) cuando se vuelva a tocar RAW/EXR.
  - Agrupar `videoLastFrame`/`videoCameraMove` en `composer.videoDirector`.
  - Consolidar suites de tests `f1-*` / `ux-f1-*` / `adversarial-*` por feature.

---

## 6. Hoja de ruta perfilada (sujeta a confirmación al iniciar la próxima sesión)

1. **Próxima sesión — Arranque inmediato en `task/ux-f1`:**
   - Ejecutar **Bloque A completo (A1–A4)** + tests unitarios correspondientes (`fit-view` incluyendo `panelSide === 'left'` y tablet, `measureTrimBox`, `ZoomPill`, icono `Frame`, anclaje por `detail.source`).
   - Confirmar con el usuario al empezar si entra también el micro-pack KISS (`designerOverlay` + `inspectDevelopLayer`) antes de verificar `check-all.mjs` + Vitest + prueba visual en `dev:sandbox`.
2. **Consulta de arquitectura pendiente — Cerrar Bloque B:**
   - Retomar la consulta completa de Bloque B con **Opus (`claude-opus-5-5-medium`)** en cuanto restablezca cuota (o cotejar con GPT si el usuario lo prefiere) y alinear con el usuario los 4 puntos de **Document ▾ / [☰•] / Settings / Save-Export-Import**.
3. **Prioridad #1 en `main` tras aprobar y fusionar `task/ux-f1` (Ola 0):**
   - Resolver `HTTP 400 /x/store/v2/commit` (`Disk copy pending`, `disk.ts`/`store-b.js` exige `delta.full`) y la carrera intermitente de `unlink` en `tests/external-cli-uploads.test.ts:93`.
4. **Después (si se solicita):** Olas 2–5 de [README.md](README.md) (`docs/ux-next/`) y `git push` de `main`.
