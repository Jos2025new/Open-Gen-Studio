# UX-Next — Rediseño Transversal de Open Gen Studio (Diseño · Foto · Video · Audio)

> **Estado (2026-12-24 — CICLO HISTÓRICO CERRADO):** tras re-diagnóstico independiente (Helium + Neon sobre `main` `aae271c4`, ver [103](../history/103-new-doc-presets-import-zip-ux-next-close.md)), este paquete se cierra como referencia histórica. Gran parte de Olas 0–3 ya está en `main` (ergonomía móvil/tablet, `ContextStrip`, `Develop` universal, `Crop`, `Auto-Develop`, `VideoDirectorBar`, `QuickMediaTrim`, `NewDocumentDialog`, `ExportPanel` B4), y `Simple ↔ Studio` / 4 Personas en `TopBar` / `ContextualActionStrip` quedaron descartados. Los bloques grandes (Foto Pro Curva/Histograma/HSL, Video Timeline, Audio Multipista, Nodos multimodales) pasan a RFCs independientes cuando se prioricen.

> Paquete completo de auditoría empírica, benchmarks, principios multi-dispositivo, especificaciones ejecutables, prototipos HTML interactivos y verificación adversarial para la evolución de **Open Gen Studio (OGS)** sobre la rama `task/ux-next` (base `main` `78e784f8`).
>
> **Frontera Fase 1 (`task/ux-f1`) vs. Olas futuras (actualizada 2026-12-06 tras poda ADR 0024):** en **`task/ux-f1`** entraron `ContextualActionStrip`, `Photo Develop` universal sobre cualquier capa raster (`OGSR` en `blobDb`, alfa premultiplicado 16/32-bit, `Auto-Develop`, `Before / After (\)`), `Live crop (C)` unificado en `Transform & Page` + `CropOverlay`, Pluma Bézier (`P`), `New document…` (`px/mm/in`), `Color` (`Fill · Stroke · Brush`), `MobileBottomSheet` (`50px`) + `ThumbQuickRail` + `touchGestures` + `StudioMobileTabs`, `VideoDirectorBar`, `Audio` unificado y `QuickMediaTrim` WAV (`studio.audio.trim_wav`). Tras revisión visual y auditoría de contexto cero, se **podaron** `DesignerPersonaBar`, `Design|Photo` y `Simple|Studio` para preservar el «marco tranquilo» de [ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md). Siguen **diferidos a Olas 0 y 2–5** (y en [prototipos HTML](mockups/prototipo-personas-multimodal.html)): personas dedicadas `Photo`/`Video`/`Audio`, `Simple↔Studio`, `workspacePresets`, `QuickAccessBar`, Curva 2D/Histograma, Timeline multipista/Mix/`-14 LUFS`, nodos `develop/sequence/audiomix` y ampliación de `Ctrl+K`. Estado real de cierre: [08-matriz-cierre-37.md](08-matriz-cierre-37.md).
>
> **Reglas rectoras verificadas:** prioridades críticas del usuario (datos `ADR 0001/0022` → claves y presupuesto `ADR 0004/0021` → UX → GUI → futuro `ADR 0030/0031` → escalabilidad), arquitectura **cohesiva, no fusionada**, identidad visual propia ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)), **cero texto explicativo de relleno** (*Dirty-Pin*) y orden nuclear **`Size → Opacity → Color (+ Textura)`**.

---

## Documentos principales (`01`–`10`)

| # | Documento | Contenido |
|---|---|---|
| 01 | [01-estado-actual-y-motor.md](01-estado-actual-y-motor.md) | Auditoría empírica con `archivo:línea`, las 10 capturas del sandbox, mapa del Shell/espacios, causas raíz de fricción en `Designer` e inventario del motor actual (Foto, Video, Audio y contratos). |
| 02 | [02-benchmark-ia-y-modulares.md](02-benchmark-ia-y-modulares.md) | Benchmark UX de 8 referentes IA y modulares (OpenArt, Higgsfield, Open Montage, Notion, Obsidian, Canva, Adobe Express, Fotor) y 10 mecánicas transferibles sobre tokens propios de OGS. |
| 03 | [03-benchmark-suites-pro-y-tactil.md](03-benchmark-suites-pro-y-tactil.md) | Disección de 5 suites profesionales y táctiles (Figma, Photoshop, Inkscape, ibis Paint, Clip Studio Paint), modelo de Personas y checklist R1–R13 contra la frustración en lienzo. |
| 04 | [04-principios-transversales-y-multidispositivo.md](04-principios-transversales-y-multidispositivo.md) | Divulgación progresiva en 3 capas (*En el Objeto · En la Mano · Bajo Demanda*), regla *Dirty-Pin*, gramática común de las 4 modalidades, presupuestos Móvil/Tablet/PC y sistema «Tu Estudio a Medida». |
| 05 | [05-propuesta-designer-y-sistema-contextual.md](05-propuesta-designer-y-sistema-contextual.md) | Especificación ejecutable del nuevo `Designer`: `Contextual Action Strip`, `ToolsPopover` sin botones `soon`, sub-barra `Vector Edit`, orden nuclear, fix de `Brush > Settings`, corredor libre en `.stage`, `Simple ↔ Studio`, Tablet Zurdo/Diestro + `Thumb Quick Rail`, Móvil `100dvh` + `Bottom Sheet` y tabla de aterrizaje `< 30 KB`. |
| 06 | [06-propuesta-modos-foto-video-audio.md](06-propuesta-modos-foto-video-audio.md) | Especificación de las Personas `Photo` (Float32, `Crop`, `1-Tap Auto-Develop`, Curva 2D + Histograma, IA en lienzo y lote), `Video` (*Shot Director* DoP + *Mix*, `First ↔ Last`, `Escenas ↔ Pistas`, `Compound Clips`) y `Audio` (`Voice · Music · SFX`, Onda WebAudio, `Beat Sync`, `-14 LUFS`, 3 carriles) + comandos `ADR 0030` y nodos `ADR 0031`. |
| 07 | [07-auditoria-critica-y-verificacion.md](07-auditoria-critica-y-verificacion.md) | Auditoría crítica adversarial cruzada, contradicciones resueltas, verificación frente a las 6 prioridades y reglas de identidad, mapa de archivos cercanos a `30 KB`, matriz de impacto vs. esfuerzo y plan maestro en Olas `0`–`5`. |
| 08 | [08-matriz-cierre-37.md](08-matriz-cierre-37.md) | Estado y evidencia de las 37 entradas de la auditoría UX-F1. |
| 09 | [09-estado-decisiones-y-proxima-sesion.md](09-estado-decisiones-y-proxima-sesion.md) | Registro vivo de decisiones aprobadas, descartes, errores reales confirmados (Bloque A), ambigüedades abiertas (Bloque B), propuestas por probar y hoja de ruta de la próxima sesión (2026-12-06). |
| 10 | [10-cierre-sesion-2026-12-07.md](10-cierre-sesion-2026-12-07.md) | Cierre de sesión UX-F1: Bloques A y B1–B3 cerrados (`cee1decf`), Packs 1–4 de KISS/escalabilidad, auditorías GPT/Neon, ajuste móvil `375 px`, estado de `B4` y pendientes de Ola 0 (2026-12-07). |

---

## Prototipos interactivos autocontenidos (`mockups/`)

Archivos HTML/CSS/JS sin dependencias ni CDNs externos, construidos sobre los tokens neutros y acentos reales de OGS ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)):

- [prototipo-adaptativo-dispositivos.html](mockups/prototipo-adaptativo-dispositivos.html): conmutador en vivo **PC (`1440px`) · Tablet (`820px`, Diestro/Zurdo + `Thumb Quick Rail`) · Móvil (`390px`, `Bottom Sheet` `peek/half/full` + `Studio Chat | Board`)**, `Simple ↔ Studio`, `Contextual Action Strip` con auto-ocultación y `Pin`, sub-barra `Vector Edit`, *Dirty-Pin* y paleta `Ctrl+K`.
- [prototipo-personas-multimodal.html](mockups/prototipo-personas-multimodal.html): conmutador en vivo entre las 4 Personas (**`Diseño` · `Foto` · `Video` · `Audio`**, clics o teclas `1..4`) con `0 px` de timeline en estático, Curva 2D arrastrable + Histograma RGB + cortinilla *Antes/Después* en Foto, DoP Camera + *Mix* + `Escenas ↔ Pistas` en Video y Onda/Espectrograma + `Beat Sync` + 3 carriles `Auto-Duck` en Audio.

---

## Evidencia empírica del sandbox (`capturas/`)

Capturas reales tomadas antes del rediseño en `npm run dev:sandbox` y referenciadas con causa raíz en [01-estado-actual-y-motor.md](01-estado-actual-y-motor.md):

1. [01-home-escritorio.webp](capturas/01-home-escritorio.webp) — `Home` escritorio (`1024×714`): tarjeta de sesión, `Latest in Library` y `TopBar`.
2. [02-studio-popover-solapado.webp](capturas/02-studio-popover-solapado.webp) — `Studio` (`1024×714`): popover `Auto / Guided / Direct` desplazado sobre el encabezado.
3. [03-create-audio-desconectado.webp](capturas/03-create-audio-desconectado.webp) — `Create → Audio` (`1024×714`): `No audio model` con botón `Generate n/a` en lima activo.
4. [04-designer-26-tools-planos.webp](capturas/04-designer-26-tools-planos.webp) — `Designer` (`1024×714`): rejilla plana de 26 herramientas con 4 `soon` deshabilitadas y `• Save error`.
5. [05-designer-texto-sin-barra-contextual.webp](capturas/05-designer-texto-sin-barra-contextual.webp) — `Designer` (`1024×714`): texto seleccionado sin barra contextual junto al objeto y `ToolHelp` contradictorio.
6. [06-designer-brush-settings-recortado.webp](capturas/06-designer-brush-settings-recortado.webp) — `Designer` (`830×902`): iconos `Tip` cortados por la mitad y `Roundness` truncado en `Brush > Settings`.
7. [07-designer-inspector-empuja-tooldock.webp](capturas/07-designer-inspector-empuja-tooldock.webp) — `Designer` (`830×902`): inspector ensanchado expulsando `ToolDock` fuera del borde izquierdo.
8. [08-designer-tablet-820x1180.webp](capturas/08-designer-tablet-820x1180.webp) — `Designer` tablet vertical (`712×1024`): paneles comprimiendo el lienzo a una franja mínima.
9. [09-home-movil-390x844-colision.webp](capturas/09-home-movil-390x844-colision.webp) — `Home` móvil (`390×844`): `Sidebar` fija de `3rem` y colisión de texto en contadores de sesión.
10. [10-studio-movil-390x844-aplastado.webp](capturas/10-studio-movil-390x844-aplastado.webp) — `Studio` con `StudioBoard` (`830×902`): columna de chat aplastada por el cajón lateral.
