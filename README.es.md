# Open Gen Studio

> **Language:** [English](README.md) · **Español**

[![Versión](https://img.shields.io/badge/versión-v0.6.0+-111827?style=flat-square)](CHANGELOG.md)
[![Licencia](https://img.shields.io/badge/licencia-Apache--2.0-2563eb?style=flat-square)](LICENSE)
[![Escritorio](https://img.shields.io/badge/escritorio-Windows%20%26%20Linux-16a34a?style=flat-square)](#descargar-e-instalar-windows-y-linux)
[![UI](https://img.shields.io/badge/UI-Desktop%20%26%20Mobile-7c3aed?style=flat-square)](#experiencia-móvil-y-tablet)

**Deja de saltar entre herramientas. Crea, dirige y termina en un solo estudio de IA local-first.**  
Chat/Agente, Nodos visuales, Designer multipágina y PDF Studio en un mismo espacio de trabajo — **empieza gratis en 1–2 clics, usa modelos locales, reutiliza tus propias suscripciones o trae tus claves API**, siempre con aprobación explícita de coste antes de gastar un solo centavo.

👉 [**Descargar para Windows y Linux**](#descargar-e-instalar-windows-y-linux) · [**Ejecutar desde el código fuente**](#o-ejecutarla-desde-el-código-fuente) · [**Novedades**](#qué-hay-de-nuevo)

---

## Empieza gratis, usa tus propias suscripciones o trae tus claves

Sin candados de créditos ni pagar dos veces por cuentas de IA que ya tienes:

- **Gratis en 1–2 clics:** conecta **OpenRouter Free** con inicio de sesión guiado en un clic o añade **NVIDIA NIM** para empezar a crear al instante sin gastar nada.
- **Reutiliza tus propias suscripciones:** conecta tus cuentas activas de **Claude**, **Codex** o **Antigravity** desde Ajustes en lugar de comprar otra bolsa opaca de créditos.
- **Modelos locales o BYOK:** conecta servidores locales compatibles con OpenAI (**Ollama**, **LM Studio**, **vLLM**) en tu propio equipo, o usa tus claves de **OpenRouter**, **fal.ai**, **NanoGPT** y **Atlas Cloud** — con detección rápida de claves desde tu entorno.
- **Control real de gasto:** cada paso de pago muestra una estimación exacta y espera tu aprobación explícita antes de ejecutarse.

---

## Tus proyectos y documentos, listos para continuar

Mantén todo tu flujo creativo en un solo entorno en lugar de repartir archivos entre cinco aplicaciones:

- **Organiza por Proyectos (`Projects`):** agrupa sesiones, assets generados, elementos de Library y documentos fuente dentro de cada proyecto.
- **Importa tus documentos y sigue trabajando:** trae archivos **PDF, DOCX, Markdown, TXT y SVG**, inspecciónalos o edítalos, abre PDFs como páginas editables en Designer o pásalos directamente al Chat y a tus flujos de Nodos sin perder contexto.
- **Studio Board integrado:** alterna lado a lado entre `Chat`, `Generations`, `Nodes` y `Designer` dentro de la misma sesión; tus assets, personajes y kits de marca viajan contigo automáticamente.

---

## Cuatro motores creativos integrados

### 1. Producción con Agente y MCP (`Studio / Chat`)
Convierte ideas en lenguaje natural en entregables completos y conecta tus propias herramientas:
- **Flujos de producción de principio a fin:** sesiones de producto, vídeos verticales UGC, storyboards, secuencias encadenadas, historias multiescena con continuidad de personaje, recorridos arquitectónicos, hojas de personaje y pósteres por capas.
- **Edición multimodal dirigida:** cambia iluminación o ángulo de cámara, sustituye fondos, edita regiones o borra objetos, anima imágenes, continúa o extiende clips, une vídeos con música, genera voces con tono (*Delivery*), efectos de sonido y transcripción.
- **Soporte MCP integrado:** conecta servidores **Model Context Protocol (MCP)** externos o locales para que el agente use tus herramientas con consentimiento explícito por servidor y por llamada.
- **Consistencia de personajes y marca:** guarda personajes, productos, escenarios o kits de marca en **Library** e invócalos con `@Nombre` en cada paso.

### 2. Flujos visuales por nodos (`Nodes`)
Conecta modelos de imagen, vídeo, audio y 3D en pipelines visuales repetibles y no destructivos:
- **Iteración paso a paso:** cambia modelos, ajusta parámetros, ramifica variaciones o relanza un solo nodo sin rehacer todo el grafo.
- **Pensado para escalar:** grupos anidados, selección múltiple, corte rápido de conexiones, hilos paralelos de agente y posición/zoom persistentes.

### 3. Designer multipágina y tipografía editorial (`Designer`)
Retoca, maqueta y remata piezas a mano sin salir de tu sesión:
- **Edición ráster, vectorial y texto enriquecido:** pinceles y lápices, pluma Bézier, booleanas, máscaras de recorte, Cuchillo, Shape Builder, **formato enriquecido por selección** (`B/I/U/S` y color por rango), encabezados (`H1–H6`), listas, checklists clicables, enlaces y panel **`Outline`** navegable.
- **Justificación y párrafo estilo Illustrator:** 7 modos de alineación (incluyendo justificado izquierda/centro/derecha/completo), control de espaciado de palabras/letras y escala de glifo, y sangrías/espaciado de párrafo en puntos — coherentes en lienzo, SVG y exportación PDF.
- **Parametric Type Studio y QR/Barcode Studio (hub `Tools`):** dibuja, vectoriza desde imágenes o remezcla fuentes `.ttf`/`.otf` con ejes globales en tiempo real y exportación `.otf`, y genera QR (ISO/IEC 18004, GS1 Digital Link) y códigos de barras 1D (`Code 128`, `EAN-13`, `UPC-A`, `Code 39`, `ITF-14`) vectoriales re-editables junto a **AI Tools** en el hub lateral `Tools`.
- **Maquetación multipágina, color y salida de imprenta:** páginas infinitas con escalado proporcional de contenido, reorganización de páginas (pares, pliegos, cuadrícula, fila/columna), agrupación de capas por página, librería vectorial reutilizable, Photo Develop y capas FX no destructivas, perfiles ICC, Papelera y exportación a PNG, JPG, WebP, SVG, PDF buscable/interactivo y **PDF/X-4 multipágina**.
- **Aceleración GPU opcional (`Auto / GPU / CPU`):** aprovecha la GPU dedicada de tu PC en escritorio (Windows y Linux) para mover capas, modos de fusión y efectos con mayor soltura.

### 4. PDF Studio local (`PDF Studio`)
Trabaja con PDFs directamente en tu equipo sin subir archivos a servicios web externos:
- **Visor e inspector integrado:** revisa páginas, extrae texto en orden de lectura, navega marcadores y detecta secciones automáticamente.
- **Operaciones sin pérdida (sin recomprimir):** divide por secciones o rangos, une documentos, reordena/rota/duplica/elimina páginas, aplica sellos vectoriales, edita metadatos y genera índices (TOC).
- **Edición en Designer y exportación buscable:** abre páginas PDF como capas editables en Designer y exporta **PDFs multipágina con texto seleccionable y fuente TrueType embebida**.

---

## Descargar e instalar (Windows y Linux)

No necesitas Node.js ni terminal:

1. Ve a [**GitHub Releases**](https://github.com/Jos2025new/Open-Gen-Studio/releases/latest).
2. Descarga el instalador para tu sistema:
   - **Windows:** `.exe` (instalador NSIS) o `.msi` *(si Windows SmartScreen muestra un aviso por ser software abierto sin firma comercial, pulsa **Más información → Ejecutar de todas formas**)*.
   - **Linux:** `.AppImage` (portable — márcalo como ejecutable) o `.deb` (Ubuntu / Debian).
3. Abre **Open Gen Studio**, entra en **Settings** y conecta un proveedor gratuito, tu suscripción existente, un modelo local o una clave API.

### O ejecutarla desde el código fuente

```bash
npm install
npm run dev
```

1. Abre <http://localhost:5173>.
2. En **Settings** (rueda dentada), elige un proveedor gratuito, un gateway local, tu suscripción o una clave API.
3. Describe lo que quieres crear y pulsa **Enter**.

Requiere Node.js 22. Para compilar instaladores de escritorio en local (Tauri v2, requiere Rust): `npm run desktop:prepare && npm run desktop:build`.

---

## Experiencia móvil y tablet

Diseñada para trabajar con soltura en teléfonos (`≤ 767 px`) y tablets sin recortar herramientas:

- **Navegación inferior unificada:** barra **`Studio | Create | Library`** con pestañas `Chat | Board` dentro de Studio.
- **Barra superior flotante de 1 fila en Designer:** cápsulas translúcidas que maximizan el lienzo con zoom integrado y menú rápido.
- **Toolbox personalizable + `Create` / `Chat` integrados:** fija y reordena herramientas desde `⋮` y elige disposición horizontal o lateral.
- **Hojas inferiores de arrastre libre y `Layers` en 2 columnas *frosted glass*:** ajuste libre de altura, plegado rápido y `Color Picker` transparente para evaluar colores directamente sobre tu diseño.

---

## Modos del agente y control de coste

Elige el modo junto al cuadro del prompt. Controla cuánto pregunta el agente — nunca cuánto gasta sin tu permiso.

| Modo | Cómo trabaja | Cuándo usarlo |
| --- | --- | --- |
| **Auto** | Decide por ti. Solo pregunta si falta algo tuyo (foto de producto, personaje, texto). Confirma el modelo una vez por sesión. | Producción diaria. |
| **Guided** | Hace siempre preguntas breves y propone direcciones creativas antes de armar el plan. | Dirección creativa fina. |
| **Direct** | Sin preguntas: usa directamente los modelos elegidos en el selector. Solo apruebas el plan. | Cuando ya sabes la configuración exacta. |

```text
Tu prompt
  → preguntas (solo si falta algo tuyo)
  → tarjeta de ajustes (modelo, resolución, duración, formato)
  → plan con estimación exacta de coste
  → tú apruebas
  → resultados
```

**Nunca se gasta dinero automáticamente.** Todo plan de pago espera tu aprobación, incluso en modo Auto. Puedes fijar un límite de gasto en Settings y, si algún precio sube antes de enviarse, la app se detiene y vuelve a preguntarte.

---

## Voz, efectos de sonido y música

Desde el modo **Audio** del compositor, o pidiéndoselo al agente:

- **Voz (TTS):** escribe el guion exacto, elige una voz y guía el tono en **Delivery** (*"cálida, pausada"*). Soporta **Gemini 3.8 Flash TTS**, GPT-4o mini TTS, ElevenLabs v4 y MiniMax Speech 2.8.
- **Efectos de sonido:** describe el sonido (*"olas suaves en la orilla"*) con **ElevenLabs Sound Effects v2** (con tope seguro de 22 s).
- **Música:** MiniMax en Atlas Cloud, con recorte local de WAV y unión de vídeo + música.

---

## Herramientas, flujos de producción y atajos

<details>
<summary><strong>Herramientas integradas y operaciones de edición (23 herramientas — las locales son siempre gratis)</strong></summary>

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

</details>

<details>
<summary><strong>Flujos de producción listos para usar (13 flujos multipaso)</strong></summary>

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

</details>

<details>
<summary><strong>Atajos de teclado (también en Settings → Shortcuts)</strong></summary>

Pulsa `Ctrl` + `+` / `-` / `0` fuera del lienzo de Designer para escalar el tamaño de texto de la interfaz.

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

</details>

---

## Almacenamiento local, privacidad y seguridad

Tu estudio corre en local en tu máquina. Tanto la app de escritorio como `npm run dev` mantienen copia en **`data/`**:

- `data/ogs.sqlite` (instalaciones nuevas) o `data/store-v2/` (JSON por sesión): sesiones, proyectos, ajustes, historial y biblioteca. **Tus claves API nunca van al estado de sesión** — viven en el llavero del sistema (`secret-tool` en Linux; respaldo `data/keys.json` con permisos `600`).
- `data/asset/`: tus imágenes, vídeos, audio y modelos 3D como archivos normales.
- `data/raster/`: las capas ráster del Designer.

Puedes respaldar todo en cualquier momento desde **Settings → Download all as ZIP** (sin tus claves). Las copias automáticas y guardas de guardado rechazan escrituras que pudieran borrar sesiones existentes por error.

### Arquitectura de seguridad
- **Claves fuera del navegador:** las llamadas a proveedores pasan por un proxy local con lista cerrada de hosts; OpenRouter Free usa OAuth PKCE y los gateways locales quedan restringidos exclusivamente a loopback.
- **MCP con protección por llamada:** los servidores MCP HTTP/SSE y locales `stdio` siguen el protocolo `2026-07-28` con consentimiento explícito al instalar/conectar/cambiar permisos y verificación anti-rug-pull antes de ejecutar herramientas externas.
- **Aislamiento local:** otra web que visites no puede leer ni borrar tus datos, y con `--host` ningún otro dispositivo de tu red puede tocarlos: el almacén solo responde a tu propio ordenador.
- Modelo completo de seguridad y pruebas: [docs/seguridad.md](docs/seguridad.md).

---

## Qué hay de nuevo

- **Proveedores gratis, gateways locales y tus propias suscripciones:** OpenRouter Free en un clic, NVIDIA NIM, gateways locales compatibles con OpenAI (Ollama, LM Studio, vLLM), suscripciones del host (`Claude`, `Codex`, `Antigravity`) y detección rápida de claves de entorno.
- **Soporte MCP integrado:** conecta servidores MCP HTTP/SSE y locales `stdio` con consentimiento granular por herramienta e integración completa con el agente.
- **PDF Studio local:** visor/inspector, operaciones sin pérdida (dividir, unir, organizar/rotar, sellar, TOC, metadatos), importación editable en Designer y exportación de PDF buscable con fuente TrueType embebida.
- **Justificación, Párrafo estilo Illustrator y formato enriquecido por selección:** 7 modos de alineación, popover `Justification…`, `Paragraph (pt)`, formato `B/I/U/S` por rango seleccionado, `Scale content`, `Arrange pages` y `Group by page`.
- **Projects, Documents, Studio Board y GPU opcional:** organización por proyectos, importación de `PDF/DOCX/MD/TXT/SVG`, tablero pizarra en Studio y aceleración GPU opcional (`Auto / GPU / CPU`) en escritorio.

Consulta el historial completo en [**CHANGELOG.md**](CHANGELOG.md).

---

## Para desarrolladores

```bash
npm run dev:sandbox   # Sandbox aislado en http://localhost:5183 (.sandbox/data)
npm test              # 22 salvaguardas + suite completa de Vitest
npm run typecheck     # Comprobación de TypeScript
npm run build         # Build de producción
```

- [**Mapa del código**](docs/map.md) · [**CHANGELOG**](CHANGELOG.md) · [**Documentación**](docs/README.md) · [**AGENTS.md**](AGENTS.md)

Hecho con React 19, Vite, TypeScript, Tauri v2 (Rust), Zustand, `@xyflow/react`, `pdf-lib`, `pdfjs-dist`, IndexedDB, SQLite, Zod y Vitest.

## Licencia

[Apache License 2.0](LICENSE). Copyright 2026 Samuel. Ver [`NOTICE`](NOTICE).
