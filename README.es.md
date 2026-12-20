# Open Gen Studio

> **Language:** [English](README.md) · **Español**

[![Versión](https://img.shields.io/badge/versión-v0.6.0-111827?style=flat-square)](CHANGELOG.md)
[![Licencia](https://img.shields.io/badge/licencia-Apache--2.0-2563eb?style=flat-square)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-22+-16a34a?style=flat-square)](#o-ejecutarla-desde-el-código-fuente)
[![Mobile & Desktop](https://img.shields.io/badge/UI-Desktop%20%26%20Mobile-7c3aed?style=flat-square)](#experiencia-móvil-y-tablet)

**Estudio creativo multimodal con IA, local y de código abierto — para escritorio, tablet y móvil.** Une en una sola sesión tres formas de trabajar que normalmente viven en plataformas separadas: **producción y edición automatizada con agente**, **lienzo visual de flujos nodales** y **edición directa por capas para el acabado final**.

Genera, dirige y edita imagen, vídeo, voz, efectos de sonido, música y 3D con tus propias claves de **OpenRouter, fal.ai, NanoGPT y Atlas Cloud** — sin suscripciones cerradas ni cajas negras de créditos, y con aprobación explícita de coste antes de gastar un solo centavo. Sin claves también arranca con modelos de demostración gratuitos.

---

## Qué hace Open Gen Studio

Toda la app se organiza en tres pilares consistentes en escritorio y móvil (**`Studio`**, **`Create`** y **`Library`**). Dentro de cada sesión trabajas sobre **tres motores integrados** que comparten galería, biblioteca de personajes/marca y contexto sin volver a generar nada:

### 1. Producción y edición automatizada con agente (`Studio` / `Chat`)
Pensado para pasar de una idea a piezas completas sin saltar entre diez herramientas:
- **Encargos completos de principio a fin:** sesiones de producto, vídeos cortos/UGC, storyboards, secuencias de planos encadenados, historias/series con continuidad, tours arquitectónicos, hojas de personaje y pósteres.
- **Edición multimodal dirigida:** cambia iluminación (*Relight*), ángulo de cámara, fondo o regiones pintadas, anima imágenes, continúa planos, extiende o edita vídeos por instrucciones, une clips con música, genera narración con control de tono (*Delivery*), efectos de sonido o transcribe audio.
- **Consistencia y control de costes:** guarda personajes, productos o kits de marca y llámalos con `@Nombre` en cualquier paso; el agente propone el plan, los modelos y el presupuesto exacto, y **nunca ejecuta un paso de pago sin tu aprobación**.

### 2. Lienzo visual y pipelines nodales (`Node` y `Omnicanvas`)
Pensado para idear, iterar y construir flujos visuales repetibles:
- **Grafos multimodales conectados:** enlaza modelos de imagen, vídeo, audio y 3D con nodos de edición, referencias y variaciones dentro de un tablero infinito.
- **Iteración no destructiva por pasos:** cada nodo guarda sus propios ajustes y resultados; cambia un modelo, ajusta un parámetro, ramifica una variante o re-ejecuta un único paso sin rehacer el resto del flujo.
- **Escala y fluidez:** grupos anidados, selección múltiple, corte rápido de conexiones, varios agentes trabajando en paralelo y persistencia exacta de posición y vista.

### 3. Edición directa y acabado profesional (`Designer`)
Pensado para terminar, maquetar y retocar tus piezas a mano dentro de la misma sesión:
- **Capas ráster, vectoriales y texto enriquecido:** pinceles y lápices, pluma Bézier, operaciones booleanas, máscaras de recorte, cuchillo, Shape Builder, **Rich Text** (`H1–H6`, `B/I/U/S`, listas, Auto-Markdown en vivo, checkboxes clicables y enlaces) y panel **`Outline`** navegable.
- **Composición, color y exportación:** páginas infinitas, **`Frames & Layouts`**, biblioteca **`Elements`** 2×2 (formas, diagramas, flechas e importación SVG/JSON), modos de vista no destructivos (`Wireframe`, `FX`, `Overlays`, `Ruler`), revelado fotográfico no destructivo, capas **FX**, perfiles ICC, Papelera y exportación a PNG, JPG, SVG, **PDF interactivo** y **PDF/X‑4 multipágina**.

Puedes pedirle al agente que mueva el trabajo entre espacios («llévalo a nodos», «mándalo al Designer», «vuelve al chat»): tus archivos, referencias y sesiones viajan contigo.

---

## Descargar e instalar (Windows y Linux)

La forma más rápida, sin instalar Node.js ni usar terminal:

1. Entra a [**GitHub Releases**](https://github.com/Jos2025new/Open-Gen-Studio/releases/latest).
2. Descarga el instalador para tu sistema:
   - **Windows:** `.exe` (instalador) o `.msi` *(si Windows SmartScreen muestra aviso por ser una app open-source sin firma comercial, pulsa **Más información → Ejecutar de todas formas**)*.
   - **Linux:** `.AppImage` (portable, dale permiso de ejecución) o `.deb` (Ubuntu / Debian).
3. Abre **Open Gen Studio**, ve a **Settings** (el engranaje) y pega tu clave API — o pruébala gratis con los modelos de demostración.

### O ejecutarla desde el código fuente

```bash
npm install
npm run dev
```

1. Abre <http://localhost:5173>.
2. En **Settings** (el engranaje), pega la clave de al menos un proveedor.
3. Escribe en el cuadro de abajo lo que quieres crear y pulsa **Enter**.

Necesitas Node.js 22. Para compilar los instaladores de escritorio localmente (Tauri v2, requiere Rust): `npm run desktop:prepare && npm run desktop:build`.

---

## Experiencia móvil y tablet

La interfaz está diseñada para usarse también en pantallas pequeñas (`≤ 767 px`) y tablets sin perder herramientas:

- **Navegación inferior unificada:** barra **`Studio | Create | Library`** con acceso directo y pestañas `Chat | Board` en Studio.
- **Barra superior flotante de 1 fila en Designer:** cápsulas traslúcidas (`← 📄 | Designs` a la izquierda; `Undo/Redo`, imán/estabilizador contextual, `Viewport %` con zoom integrado y menú `☰` a la derecha) dejando el máximo lienzo libre.
- **Toolbox personalizable + `Create` / `Chat` integrados:** reordena y fija herramientas desde `⋮`, cambia entre disposición horizontal o lateral y abre `Create` o `Chat` sin salir del lienzo.
- **Hoja inferior táctil y `Layers` de 2 columnas:** `MobileBottomSheet` con arrastre libre de altura (sin rebote), plegado rápido en `×` conservando la barra flotante `Panels`, y panel `Layers` de 2 columnas con acabado *frosted glass*, menú compacto `+ Add`, `Merge down` y `Group/Ungroup` al alcance del pulgar.
- **`Color Picker` sobre lienzo real y bottom sheets nativos:** fondo sin oscurecer detrás del selector para evaluar colores reales, valores `H/S/L/A` en columna junto a cada deslizador y popovers convertidos automáticamente en hojas táctiles.

---

## El agente, en tres modos

Eliges el modo junto al cuadro de texto. Cambia cuánto te pregunta, nunca lo que se gasta sin tu permiso.

| Modo | Cómo trabaja | Cuándo usarlo |
| --- | --- | --- |
| **Auto** | Decide por ti. Solo pregunta si falta algo que cambia el resultado, como la foto de tu producto. Confirma el modelo una vez por sesión. | El día a día. |
| **Guided** | Siempre te hace unas preguntas antes del plan y te ofrece opciones creativas. Confirmas los ajustes en cada petición. | Cuando quieres decidir los detalles. |
| **Direct** | No pregunta nada: usa los modelos que elegiste en el selector. Lo único que apruebas es el plan. | Cuando ya sabes exactamente qué quieres. |

### Cómo avanza una petición

```
Tu mensaje
  → preguntas (solo si falta algo tuyo: tu producto, tu personaje, tu texto)
  → tarjeta de ajustes (modelo, resolución, duración, formato)
  → plan con su coste
  → apruebas
  → resultados
```

**El dinero nunca se gasta solo.** Todo plan con coste espera tu aprobación, también en Auto. Ajustas un límite de gasto en Settings, y si un paso se va a encarecer antes de enviarse, la app se detiene y te pregunta.

---

## Herramientas sobre tus resultados

Sobre cualquier imagen o vídeo puedes pedir, con palabras o desde el menú, una de estas operaciones. Las que dicen «gratis, local» no llaman a ningún proveedor. Si pides algo que una herramienta no alcanza, por ejemplo 8K con upscale, la tarjeta del plan te lo dice antes de aprobar.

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

## Flujos listos

Encargos completos que el agente sabe organizar paso a paso. Pídelos con tus palabras («hazme un tour de esta casa») o elígelos en el compositor.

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

## Voz y efectos de sonido

En el modo **Audio** del compositor, o pidiéndoselo al agente:

- **Voz:** escribe exactamente lo que se dice. Elige la voz y, con Gemini o GPT-4o mini, describe el tono en **Delivery** («cálida, pausada»). Si no eliges modelo, se usa **Gemini 3.8 Flash TTS**, uno de los mejor valorados, a 0,05 USD por cada 1000 caracteres. También están GPT-4o mini TTS (el más barato), ElevenLabs v4 y MiniMax Speech 2.8.
- **Efectos:** describe el sonido («olas suaves en la orilla»). Se usa **ElevenLabs Sound Effects v2**. Como la duración la decide el modelo, el coste se presupuesta a su máximo, 22 s.

Funcionan con una clave de **NanoGPT**. La música sigue con MiniMax en Atlas Cloud.

## Tus personajes y productos, siempre iguales

Guarda un personaje, un producto o un lugar en la **biblioteca** con un nombre y llámalo con `@Nombre` en cualquier sesión. La app envía su imagen a cada paso que lo menciona, para que no cambie de un plano a otro. Una imagen que solo usas como referencia no se guarda en la biblioteca si no lo pides.

---

## Atajos de teclado

También están en **Settings → Shortcuts**. «Mod» es Ctrl, o ⌘ en Mac. Mientras escribes en un campo, los atajos no se activan.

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

## Dónde quedan tus datos

La app se ejecuta en tu navegador. Mientras corre `npm run dev`, el servidor local guarda además una copia en la carpeta **`data/`**:

- `data/ogs.sqlite` (en carpetas nuevas) o `data/store-v2/` (JSON por sesiones en carpetas existentes, con `data/state.json` heredado): sesiones, ajustes, historial y biblioteca. **No incluyen tus claves**: viven en el llavero del sistema (`secret-tool`). Si tu sistema no lo tiene o falla, se guardan en `data/keys.json` (permisos 600) y Settings → Providers te lo avisa.
- `data/asset/`: tus imágenes y vídeos como archivos normales.
- `data/raster/`: las capas del Designer.

Si borras el almacenamiento del navegador, todo vuelve desde `data/` al recargar. Para hacer una copia de seguridad, copia esa carpeta, o descárgala desde **Settings → Download all as ZIP** (sale sin tus claves). «Wipe all data» no la borra: la aparta como `data.bak-<fecha>`. La app también guarda copias automáticas y rechaza un guardado que perdería de golpe gran parte de tus sesiones.

`data/` está fuera de git. Si venías de una versión anterior, la primera vez que arranca mueve tus claves al llavero y deja copias (`*.bak-keys-<fecha>`, `backups/`, `data.bak-*` e instantáneas de `store-v2`) que **todavía pueden contener las claves antiguas**: bórralas a mano cuando verifiques que todo funciona.

---

## Qué hay de nuevo en v0.6.0

- **Rich Text, `Outline` y PDF interactivo:** texto enriquecido (`H1–H6`, `B/I/U/S`, listas, Auto-Markdown en vivo, checklists clicables), navegación por encabezados y exportación PDF con enlaces y marcadores.
- **Móvil renovado:** navegación `Studio | Create | Library`, topbar flotante de 1 fila, `MobileBottomSheet` con arrastre libre, `Layers` en 2 columnas *frosted glass* y `Color Picker` sin oscurecer el lienzo.
- **Designer más completo y rápido:** modos de viewport no destructivos (`Wireframe`/`FX`/`Overlays`), `Elements` 2×2 con diagramas e importación SVG/JSON, `Frames & Layouts`, páginas infinitas, Papelera, PDF/X‑4 multipágina, caché vectorial y guardado en *Web Worker*.

Consulta el detalle por entrega en el [**CHANGELOG**](CHANGELOG.md).

---

## Probar sin tocar tus datos

```bash
npm run dev:sandbox
```

Arranca una copia aislada en <http://localhost:5183> con su propia carpeta, `.sandbox/data`. Es el lugar para probar cambios y automatizaciones: lo que pase ahí no llega a tus sesiones reales.

Solo en el sandbox hay un **CLI externo** (piloto): `npm run cli -- --help` (`find`, `run`, `status`, `fetch`, `upload`) deja que un agente de fuera use los mismos comandos que el agente interno, sobre una pestaña que tú vinculas y con tu aprobación para escribir, gastar o borrar ([ADR 0030](docs/decisions/0030-nucleo-de-comandos.md)).

---

## Para quien lee o cambia el código

| Comando | Qué hace |
| --- | --- |
| `npm test` | Salvaguardas, documentación, tamaños, mapa del código y la suite completa. |
| `npm run test:related` | Solo los tests que alcanzan los archivos que cambiaste. |
| `npm run typecheck` | Comprueba los tipos. |
| `npm run build` | Compila; `npm run preview` sirve la versión compilada. |

Por dónde empezar:

- [**Mapa del código**](docs/map.md): qué depende de qué y qué lugares deben decir lo mismo. Léelo antes de cambiar nada.
- [**CHANGELOG**](CHANGELOG.md): qué cambió y cuándo, en lenguaje de usuario.
- [**Documentación**](docs/README.md): cada función con su código y su test, las decisiones tomadas y el historial.
- [**AGENTS.md**](AGENTS.md): las reglas para agentes de IA que trabajan en este repositorio.

Hecho con React 19, Vite, TypeScript, zustand, @xyflow/react, IndexedDB, zod y Vitest.

## Seguridad, en corto

- **Tus claves están en el llavero del sistema**, no en `data/state.json` ni en la página (que solo guarda un marcador `ogs:****1234`). Las llamadas a los proveedores pasan por un proxy local con lista cerrada de hosts. Sin llavero, quedan en `data/keys.json` con permisos 600. Como siempre, conviene no compartir `data/` ni sus copias.
- **Otra web que visites no puede leer ni borrar tus datos**, y con `--host` ningún otro dispositivo de tu red puede tocarlos: el almacén solo responde a tu propio ordenador.
- El detalle, con la prueba de cada punto, está en [docs/seguridad.md](docs/seguridad.md).

## Alcance y límites

- **Hecha para trabajar en tu ordenador, tú solo.** Por eso no pide usuarios ni contraseña. Si la publicas como web estática, pierdes la copia en disco y las rutas auxiliares `/x/*`.
- **Precios de Atlas Cloud:** antes de generar, la app pide a Atlas el precio exacto. Si esa consulta falla, muestra un mínimo (`≥`) y el plan sigue esperando tu aprobación: un mínimo nunca se toma como precio cerrado.
- **Vídeos de entrada grandes:** fal y NanoGPT los reciben embebidos, así que conviene usar clips ligeros.

## Licencia

[Apache License 2.0](LICENSE). Puedes usar, modificar y distribuir la app, también con fines comerciales, si conservas el aviso de copyright y el archivo [`NOTICE`](NOTICE) e indicas los cambios. La licencia no permite usar el nombre del proyecto ni del autor para promocionar derivados.

Copyright 2026 Samuel.
