# 02 — Benchmark UX de IA Creativa, Diseño Ágil y Espacios Modulares

> Investigación comparativa de interacción, arquitectura de información y ergonomía multimodal sobre **OpenArt, Higgsfield, Open Montage, Notion, Obsidian, Canva, Adobe Express y Fotor**, contrastada con la base actual de Open Gen Studio (`Home`, `Studio`, `Create/Tools`, `Designer`, `Nodes` y `Library`).

## 0. Regla de oro: mecánica UX frente a identidad visual propia

Open Gen Studio cuenta con una gramática visual cerrada ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md), [sistema visual de tarjetas](../propuesta-sistema-visual-tarjetas.md) y [bases y resaltado](../propuesta-temas.md)):
- **Identidad intocable:** bases neutras (`Atlas`, `Grafito`, `Claro`, `Blanco`), seis resaltados verificados, **marco tranquilo** (activos neutros `--active-bg`/`--active-text`; acento solo en acción primaria, selección en tarjeta y progreso en vivo), píldoras (`999px`), campos `--field-*` y plantillas `card-s/m/l` (plegado `.card-done` y dos variantes: `Decisión` y `Resultado`).
- **Qué extraemos:** cero colores ni estéticas ajenas; solo **mecánicas de ergonomía**: revelación progresiva, barras mutantes por activo, escalera de 1 clic a grafo y paridad móvil/tablet/PC.

---

## 1. Análisis profundo por aplicación (las 8 referencias)

### 1.1 OpenArt — Simplicidad radical sobre tuberías generativas complejas

OpenArt cierra la brecha entre la potencia cruda de grafos tipo ComfyUI y el creador que necesita iterar ilustraciones, personajes o retoques sin cablear tensores.

- **Tarjetas compactas de parámetros (*App Wrapper* sobre grafo):** traduce un flujo `.json` complejo en 3–4 tarjetas semánticas humanas: (1) *Intención/Prompt* (con mejora opcional a un clic), (2) *Modelo + Estilo/LoRA* con un único deslizador de fuerza, (3) *Proporción y lote*, y (4) un acordeón plegado *Advanced* al fondo para semilla, pasos o *denoise*. Oculta cargadores VAE, *conditioning* y *samplers*.
- **Inpainting guiado de máscara directa:** pintar con brocha sobre el lienzo empareja en segundo plano el modelo de *inpaint*, el difuminado de borde (*feathering*) y la referencia de identidad activa. El usuario solo define «qué región cambiar» y «cuánto cambiarla», nunca la codificación latente.
- **Personajes y estilos consistentes (`@Character` / `@Style`):** en *Consistent Character* y modo *Story*, un sujeto entrenado o anclado desde una imagen maestra pasa a ser un **chip de bloqueo persistente** entre escenas, separando «quién aparece» (identidad fija) de «qué hace o dónde está» (pose/entorno variable).
- **Puente *Guided* ↔ *Flow* (nodos):** un flujo se usa a diario como formulario limpio de una columna (*App View*) o se abre como tubería secuencial/nodal (*Flow*) cuando un experto necesita inyectar un ControlNet o alterar pasos intermedios.
- **Contraste con OGS:** OGS ya dispone de `SpacePanel` ([features/create-space.md](../features/create-space.md)), `Subject` en `Library` ([features/biblioteca-kits.md](../features/biblioteca-kits.md)) y `Nodes`. La oportunidad UX es directa: exponer cualquier grafo de `Nodes` como tarjeta limpia de formulario en 1 clic, y elevar personajes/estilos de `Library` a chips `@Sujeto` persistentes en el compositor.

### 1.2 Higgsfield — Dirección cinematográfica de vídeo en móvil y PC

Higgsfield sustituye el azar del texto libre en vídeo IA por el lenguaje visual e inmediato de un director de fotografía (*DoP*).

- **Presets visuales de cámara sin jerga intimidante:** el eje de control no son parámetros matemáticos, sino un catálogo visual con mini-bucles animados (*Dolly In*, *Crash Zoom*, *360 Orbit*, *Crane Up*, *Handheld*, *FPV Drone*) agrupados en *Basic*, *Cinematic* y *Trending*. El ojo entiende el movimiento en menos de un segundo.
- **Combinación *Mix* sin curvas 3D:** *Higgsfield Mix* encadena dos movimientos físicos en un mismo plano (p. ej. *Push-in* + *Orbit*) mediante ranura A + ranura B con peso relativo, evitando editores de curvas imposibles de manejar con dedos.
- **Flujo *Keyframe-first* (`Soul` → `DoP` → `Speak`):** guía a fijar primero un fotograma clave sólido (subido o generado con consistencia de textura) y aplicar después el movimiento de cámara o la interpretación vocal (*Speak* para sincronía labial). Ahorra saldo, reduce artefactos y asegura el encuadre exacto.
- **Ergonomía *Reel / Mobile-first* y expansión a lienzo:** en móvil todo ocurre en tres toques de pulgar en formato 9:16 nativo (fotograma → tarjeta de cámara → nota corta de acción → render). En PC, *Magic Canvas* y *ReelMagic* llevan esa misma unidad mínima a secuencias multi-plano en lienzo infinito antes de gastar en el render final.
- **Contraste con OGS:** en `Create → Video`, OGS cubre prompt, modelo, proporción, duración y referencias ([features/create-space.md](../features/create-space.md)), pero deja el movimiento de cámara y los extremos `Inicio → Fin` al texto libre. Añadir selectores visuales de cámara y ranuras de fotograma inicial/final dará dirección cinematográfica inmediata.

### 1.3 Open Montage — Arquitectura abierta de montaje multimodal y agéntico

Open Montage (`calesthio/OpenMontage`) estructura un estudio de producción abierta donde el agente y el usuario colaboran sobre manifiestos y activos auditables en vez de cajas negras.

- **Jerarquía explícita `Proyecto → Escenas → Shots`:** en vez de producir un MP4 monolítico o exigir edición manual fotograma a fotograma desde el minuto cero, divide el relato en **Escenas** (bloques narrativos) y **Shots** (planos con fuente visual, duración, locución, subtítulo cinético y transición). Regenerar un solo plano no desarma el resto del vídeo.
- ***Backlot* local auditable y puertas de calidad/coste:** separa el razonamiento del agente de un tablero local en disco (*Backlot*) que guarda estados por escena, activos generados/recuperados, trazabilidad de decisiones, presupuesto estimado y puertas de aprobación humana antes de renderizar.
- **Pistas desacopladas y composición declarativa:** voz (*TTS* local o API), música, subtítulos rítmicos y vídeo se sincronizan mediante composición declarativa (`remotion-composer` en React/TS o HyperFrames + FFmpeg), combinando componentes limpios (`TalkingHead`, tarjetas de texto, subtítulos) con vídeo generativo.
- **Vía local gratuita + sondeo multi-proveedor:** soporta flujo 100 % local y gratuito (archivos propios, stock abierto, Piper TTS, FFmpeg) o decenas de proveedores de vídeo con sondeo uniforme a ~5 s y recuperación por ID (analizado en [investigacion-sondeo-video.md](../investigacion-sondeo-video.md)).
- **Contraste con OGS:** encaja de forma natural con `PlanCard` (`card-v-decision` con aprobación previa de coste), guardado local protegido ([ADR 0022](../decisions/0022-guardado-local-first-sin-bloqueo.md)) y comandos JSON ([ADR 0030](../decisions/0030-nucleo-de-comandos.md)). Inspira dotar a OGS de una entidad ligera de **Secuencia de escenas** tipo *Backlot* compartida entre agente y humano.

### 1.4 Notion — Lienzo limpio, comando `/` y propiedades progresivas

Notion demostró que una herramienta profunda puede abrirse con cero intimidación combinando tres mecánicas:

- **Lienzo silencioso (*Zero-state* limpio):** la vista arranca sin barras repletas de iconos ni paneles abiertos; todo el espacio pertenece al contenido hasta que el usuario expresa intención.
- **Comando `/` contextual con filtrado instantáneo:** teclear `/` despliega junto al cursor un menú categorizado que filtra al escribir (`/im`, `/vid`, `/col`), 100 % operable con teclado (`↑/↓`, `Enter`, `Esc` devolviendo foco exacto al texto y esquivando bordes de ventana). Sirve de catálogo descubrible para novatos y de atajo ultrarrápido para expertos.
- **Barra flotante sobre selección + propiedades bajo demanda:** las acciones de formato solo flotan sobre el elemento resaltado y desaparecen al soltarlo. Los bloques avanzados muestran en línea una vista limpia y relegan filtros, esquemas o metadatos a popovers secundarios al pulsar sus etiquetas o `⋯`.
- **Contraste con OGS:** el **marco tranquilo** ([ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)) ya silencia turnos y tarjetas resueltas (`.card-done`). Incorporar `/` y `@` en `HomeBar`, `Composer` y `Designer` permitirá invocar operaciones de `ops.ts`, modelos, comandos `ADR 0030` o entradas de `Library` sin apartar las manos del teclado.

### 1.5 Obsidian — Local-first, paneles acoplables y complejidad progresiva

Obsidian logra que la misma aplicación funcione como bloc minimalista el primer día y como estación modular personalizada para usuarios avanzados.

- **Filosofía *Local-first* real:** datos en disco local, apertura instantánea sin red y propiedad total sin bloqueos artificiales de nube.
- **Paneles divisibles y *Workspaces* en 1 clic:** vistas acoplables, apilables o divisibles en cualquier eje. Su módulo *Workspaces* fotografía disposiciones completas de paneles (p. ej. «Boceto limpio», «Edición doble», «Producción») para alternarlas al instante según la tarea cognitiva.
- **Paleta de comandos universal (`Ctrl/Cmd + P`):** buscador difuso único para toda acción registrada, enseñando el atajo de teclado a la derecha de cada fila (aprendizaje pasivo) y filtrando según disponibilidad real.
- **Capacidades encendibles (*Core Plugins*):** la interfaz base permanece limpia porque utilidades especializadas (grafo, grabadora de audio, *workspaces*, propiedades) se activan o apagan según el perfil del usuario sin dejar ruido residual cuando están apagadas.
- **Contraste con OGS:** OGS ya posee guardado *local-first* ([ADR 0022](../decisions/0022-guardado-local-first-sin-bloqueo.md)), riel modular `PanelRail` con módulos flotantes/acoplados ([historial 080](../history/080-2026-12-W49-panel-modular-designer.md)) y núcleo de 86+ comandos con `available(ctx)` ([ADR 0030](../decisions/0030-nucleo-de-comandos.md)). Añadir una **Paleta `Ctrl/Cmd+K`** sobre `ADR 0030` y **Workspaces guardables** sobre `PanelRail` cierra el círculo con mínima fricción técnica.

### 1.6 Canva — Barra contextual conducida por el objeto y fluidez multidispositivo

La velocidad de Canva nace de una invariante estricta: **la barra contextual nunca enseña herramientas del programa; enseña solo los verbos del objeto seleccionado**.

- **Mutación total según el tipo de elemento:**
  - *Imagen:* `Edit Photo` (borrador mágico, quitar fondo, expandir, ajustes), `Crop/Flip`, `Animate`, `Transparency`.
  - *Vídeo:* `Edit Video`, tijera `Trim` con duración visible (`04.2s`), `Playback` (bucle/autoplay), `Speed`, `Volume`.
  - *Audio:* `Volume`, `Fade in/out`, región activa y **`Beat Sync`** (detecta el pulso musical con IA, dibuja marcas sobre la onda y encaja los cortes de clip al ritmo en 1 clic).
  - *Texto:* fuente, tamaño, color (con paleta del *Brand Kit* en cabecera), alineación, efectos y espaciado.
- **Brand Kit accionable a 1 clic:** logos, fuentes y paletas aparecen integrados dentro de cada selector activo y permiten rotar combinaciones de marca en un toque.
- **Paridad móvil, tablet y PC cambiando el contenedor físico:** en escritorio la barra vive arriba en horizontal y abre paneles laterales sin tapar el lienzo; en móvil los mismos verbos bajan a un **carrusel horizontal de pulgar** que abre hojas inferiores (*bottom sheets*) de media altura y soporta zoom de pellizco sobre pistas.
- **Contraste con OGS:** OGS ya tiene *Brand Sync* vivo ([features/biblioteca-kits.md](../features/biblioteca-kits.md)) y `ToolDock` contextual en Designer ([propuesta-toolbox-dock.md](../propuesta-toolbox-dock.md)). Extender esa barra polimórfica a capas y activos de **Foto, Vídeo y Audio** —con conversión automática a hoja inferior en móvil— eliminará saltos innecesarios entre espacios.

### 1.7 Adobe Express — Puente «todo en uno» sobre un único documento vivo

Adobe Express evita cambiar de aplicación cuando una pieza gráfica necesita transformarse en vídeo corto con voz y música.

- **De diseño estático a vídeo sin cambiar de lienzo:** un cartel o post suma duración o escenas nuevas en el mismo escenario donde viven vectores, textos, guías y activos de marca enlazados.
- **Doble escala temporal (Escenas tipo *Storyboard* + *Timeline* plegable):** por defecto muestra **tarjetas de Escena** ordenables (como diapositivas con miniatura y transición), evitando asustar con pistas multipista. Solo al pulsar «Mostrar tiempos de capas» asoma la pila fina para alinear títulos, voz y música, volviendo a plegarse al terminar.
- **Audio y voz IA sobre el documento:** locución directa o generada, limpieza de voz en un interruptor (*Enhance Speech*) y transcripción automática a subtítulos animados editables como cualquier capa de texto.
- ***Quick Actions* de entrada/salida rápida:** acciones atómicas (quitar fondo, recortar MP4, redimensionar multi-formato, limpiar audio) que resuelven una tarea puntual en segundos e incluyen un botón «Seguir editando en el estudio» para profundizar sin re-subir el archivo.
- **Contraste con OGS:** OGS separa `Tools` (`ops.ts`), `Create`, `Studio` y `Designer` ([features/home.md](../features/home.md)). Incorporar transiciones directas **«Seguir en Designer / Añadir a Secuencia»** desde cualquier resultado y una **tira plegable de Escenas** conectará diseño estático y vídeo ligero con naturalidad.

### 1.8 Fotor — Qué hace inmediato y satisfactorio un «Modo Foto» dedicado

Abrir un entorno lleno de plumas Bézier, booleanas y nodos solo para mejorar o limpiar una fotografía produce fatiga visual. Fotor destaca aislando un **Modo Editor de Fotos** libre de ruido vectorial.

- **Satisfacción en 1 clic (*1-Tap Enhance* reversible):** el primer control visible corrige exposición, contraste, sombras y nitidez de golpe, acompañado siempre de un **comparador instantáneo Antes / Después** y un deslizador de intensidad global para conservar el control humano.
- **Cuatro bloques fotográficos claros:** (1) *Ajustes limpios* (recorte con proporciones/tercios, enderezado, luz, color, detalle), (2) *IA focalizada* (*Magic Eraser* pintando directo sobre objetos molestos, quitar fondo, expandir encuadre), (3) *Retoque*, y (4) *Estilos/LUTs* graduables.
- **Edición por lotes (*Batch Photo Editor*):** permite arrastrar decenas de fotos (catálogos, referencias de personaje, producto) y aplicar mejora, recorte, escalado o formato de salida de una sola pasada.
- **Contraste con OGS:** OGS posee un motor fotográfico superior (ICC, Float32 lineal, revelado RAW/EXR AgX/ACES, FX y operaciones IA), pero repartido entre `Layer properties` y `Tools`. Empaquetar una **vista enfocada de Revelado y Retoque** con comparador Antes/Después y lote directo pondrá ese motor al alcance de cualquiera en 1 clic.

---

## 2. Resolución transversal de los 4 retos de diseño

1. **Principiante (1 clic) → Experto técnico sin callejones sin salida:**
   - *Escalón 0:* acción automática con buen criterio (*1-Tap Enhance*, *Camera Preset*, modo *Auto* en OGS).
   - *Escalón 1:* 3–4 controles esenciales en tarjeta compacta o barra contextual sin jerga interna (OpenArt, Canva).
   - *Escalón 2:* inspectores acoplables, comando `/` y paleta `Ctrl+K` (Notion, Obsidian).
   - *Escalón 3:* abrir la misma operación como grafo de `Nodes` o secuencia JSON/CLI (`ADR 0030` / `ADR 0031`). Subir de escalón nunca descarta el trabajo previo.
2. **Foto, Vídeo y Audio rápidos sin abrumar:**
   - El objeto seleccionado dicta el 100 % de los controles visibles (Canva), el retoque fotográfico esconde herramientas vectoriales (Fotor) y el montaje usa **tarjetas de Escena plegables** antes que pistas NLE complejas (Adobe Express, Open Montage).
3. **Personalización modular y *local-first*:**
   - Lienzo limpio de partida (Notion) + paneles acoplables/flotantes, *Workspaces* guardables en 1 clic y módulos avanzados ocultables por perfil sobre almacenamiento local inmediato (Obsidian, `ADR 0022`).
4. **Continuidad móvil, tablet y PC:**
   - Identidad funcional idéntica cambiando la ergonomía física: barra superior y rieles laterales en escritorio ↔ dock/carrusel inferior de pulgar y *bottom sheets* deslizables en pantallas táctiles (Canva, Higgsfield).

---

## 3. Matriz comparativa sintética

Escala: **★★★★★** referente · **★★★★☆** muy sólido · **★★★☆☆** funcional/parcial · **★★☆☆☆** secundario · **★☆☆☆☆** fuera de foco.

| Aplicación | Simplicidad inicial (1 clic) | Potencia experta | Edición rápida Foto | Flujo y dirección Vídeo | Flujo y sync Audio | Móvil / Tablet | Modularidad y Local-first |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **OpenArt** | ★★★★☆ | ★★★★☆ | ★★★★☆ | ★★★☆☆ | ★★☆☆☆ | ★★★☆☆ | ★★★☆☆ |
| **Higgsfield** | ★★★★★ | ★★★★☆ | ★★★☆☆ | ★★★★★ | ★★★☆☆ | ★★★★★ | ★★☆☆☆ |
| **Open Montage** | ★★★☆☆ | ★★★★★ | ★★☆☆☆ | ★★★★★ | ★★★★☆ | ★☆☆☆☆ | ★★★★★ |
| **Notion** | ★★★★★ | ★★★★☆ | ★☆☆☆☆ | ★☆☆☆☆ | ★☆☆☆☆ | ★★★★☆ | ★★★★☆ |
| **Obsidian** | ★★★★☆ | ★★★★★ | ★☆☆☆☆ | ★☆☆☆☆ | ★★☆☆☆ | ★★★★☆ | ★★★★★ |
| **Canva** | ★★★★★ | ★★★☆☆ | ★★★★☆ | ★★★★☆ | ★★★★☆ | ★★★★★ | ★★☆☆☆ |
| **Adobe Express** | ★★★★★ | ★★★☆☆ | ★★★★☆ | ★★★★☆ | ★★★★☆ | ★★★★☆ | ★★☆☆☆ |
| **Fotor** | ★★★★★ | ★★★☆☆ | ★★★★★ | ★★☆☆☆ | ★☆☆☆☆ | ★★★★☆ | ★★☆☆☆ |
| **OGS (actual)** | ★★★☆☆ | ★★★★★ | ★★★★☆ *(motor)* / ★★★☆☆ *(flujo)* | ★★★☆☆ *(genera; sin montaje)* | ★★☆☆☆ *(genera; sin corte/sync)* | ★★★☆☆ *(parcial)* | ★★★★☆ *(local + PanelRail + CLI)* |

> **Diagnóstico clave:** OGS ya lidera en **potencia experta, motor de color/marca, persistencia local y núcleo de comandos** (`★★★★★` / `★★★★☆`). El salto UX consiste en llevar su **inmediatez inicial, edición rápida multimodal y continuidad táctil** a `★★★★★` sobre sus propios tokens.

---

## 4. Diez mecánicas transferibles concretas para Open Gen Studio

Construidas sobre primitivos existentes de OGS (`card-s/m/l`, `.card-done`, `ChipPop`, `ModelField`, `--field-*`, `ToolDock`, `PanelRail`, `Library` y `ADR 0030`), respetando [ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md).

### M1. Paleta universal `Ctrl/Cmd+K` y disparadores `/` y `@` sobre `ADR 0030`
- **Inspiración:** Notion (`/`) + Obsidian (`Command Palette`) + OpenArt (`@Character`).
- **Traducción a OGS:** un buscador único (`--pop-w`, estado activo neutro `--active-bg` y atajos en `--text-3`) alimentado en directo por `findCommands` y `available(ctx)` ([ADR 0030](../decisions/0030-nucleo-de-comandos.md)). Dentro de `HomeBar`, `Composer` y `Conversation`, `/` filtra herramientas/operaciones de `ops.ts` y `@` inserta personajes, estilos, kits o fuentes de `Library` como píldoras `.cc-mini` persistentes.
- **Impacto:** acceso instantáneo a cualquier capacidad o sujeto consistente sin navegar menús.

### M2. Barra contextual polimórfica por tipo de medio (Foto · Vídeo · Audio · Vector)
- **Inspiración:** Canva + Adobe Express.
- **Traducción a OGS:** reutilizar la tira contextual de `ToolDock` y el visor de `SpaceBoard` con controles `--field-*` ([ADR 0024 O](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md)) que mutan al 100 % según la selección:
  - *Imagen:* `Mejorar 1-clic`, `Quitar fondo`, `Borrador IA`, `Expandir`, `Revelar`, `Recortar`.
  - *Vídeo:* `Recortar In/Out`, `Velocidad`, `Extraer fotograma`, `Animar / Continuar`, `Silenciar`.
  - *Audio:* `Volumen`, `Fundido E/S`, `Limpiar voz`, `Marcar pulsos (Beat)`.
- **Impacto:** elimina el rodeo actual «seleccionar activo → marcar acción sugerida → pulsar Go → saltar a `Tools`».

### M3. «Modo Revelado y Retoque Rápido» con Antes/Después y lote limpio
- **Inspiración:** Fotor + Adobe Express *Quick Actions*.
- **Traducción a OGS:** ofrecer sobre cualquier imagen una vista enfocada (preset de `PanelRail` + `ToolDock` reducido sin ruido vectorial) que agrupa el revelado lineal Float32/RAW/AgX existente, recorte inteligente, brocha de borrado IA, botón `Mejorar` reversible, comparador **Antes / Después** (pulsación o cortinilla) y acción **«Aplicar a N seleccionadas»**.
- **Impacto:** convierte el motor fotográfico avanzado de OGS en una experiencia inmediata y gratificante de 1 clic.

### M4. Selector visual de Dirección de Cámara (*DoP*) y ranuras `Inicio ↔ Fin`
- **Inspiración:** Higgsfield (*DoP* + *Mix*).
- **Traducción a OGS:** en `Create → Video` y nodos de vídeo, sumar junto a `ModelField` un chip en píldora `Cámara ▾` que abra un `ChipPop` con teselas visuales de movimiento (*Estático*, *Dolly*, *Órbita*, *Grúa*, *Paneo*, *Mano*, más ranura secundaria *Mix*) y dos ranuras explícitas de miniatura: **`Fotograma inicial`** y **`Fotograma final`** según soporte de la familia del modelo.
- **Impacto:** control cinematográfico predecible con ratón o pulgar sin depender de prompts largos.

### M5. Tira plegable de Escenas + *Backlot* ligero de Vídeo y Audio
- **Inspiración:** Open Montage (*Scenes/Shots* + *Backlot*) + Adobe Express + Canva (*Beat Sync*).
- **Traducción a OGS:** un panel inferior plegable de **Secuencia** que por defecto muestra solo **tarjetas de Escena** ordenables (`Escena 1 · 3.5s`, `Escena 2 · 4.0s`) más una pista compacta de **Voz** y otra de **Música** con detección local de picos rítmicos para encajar cortes al compás en 1 clic. El recorte fino por pistas solo se despliega al pulsar «Expandir tiempos», y el agente puede armar o revisar el guion mediante `PlanCard` (`card-v-decision`).
- **Impacto:** habilita montaje ágil de reels, historias y anuncios dentro de OGS sin convertirse en un NLE pesado.

### M6. Escalera continua `Ver como App` ↔ `Abrir en Nodos`
- **Inspiración:** OpenArt (*Guided Wrapper* ↔ *Flow*).
- **Traducción a OGS:** todo grafo de `Nodes` ([ADR 0031](../decisions/0031-nucleo-de-nodos.md)) con entradas marcadas puede ejecutarse en `Tools`/`Create` como una tarjeta limpia `card-l` mostrando únicamente sus campos humanos y coste; a la inversa, toda herramienta compuesta incluye «Abrir tubería en Nodos» para inspección o cableado experto.
- **Impacto:** conecta principiantes y usuarios técnicos en un único continuo sin rehacer trabajo.

### M7. *Workspaces* guardables en 1 clic y capacidades activables por perfil
- **Inspiración:** Obsidian (*Workspaces* + *Core Plugins*).
- **Traducción a OGS:** añadir en el Centro de Control (`☰•`) presets instantáneos de disposición (*Lienzo limpio*, *Foto y Revelado*, *Diseño y Marca*, *Ilustración*, *Guardar actual*) guardados en `localStorage` (fuera de la persistencia protegida, como `ogs-base` en [propuesta-temas.md](../propuesta-temas.md)) sobre el estado de `PanelRail` ([historial 080](../history/080-2026-12-W49-panel-modular-designer.md)), `ToolDock` y `Conversation`, permitiendo además ocultar módulos expertos (CMYK/ICC, CLI, Nodos) cuando no se usan.
- **Impacto:** personalización radical sin ensuciar la interfaz inicial.

### M8. Tarjetas de dos niveles con resumen explícito de desviaciones (`.cc-mini`)
- **Inspiración:** OpenArt (acordeón semántico) + Notion + [ADR 0024](../decisions/0024-identidad-visual-tarjetas-bases-resaltado.md).
- **Traducción a OGS:** limitar el primer plano de `SpacePanel`, `ToolsPanel` y `SettingsCard` a **máximo 4 decisiones primarias** (Intención, Modelo/Sujeto, Formato/Duración, Acción con `$coste`). Todo parámetro avanzado vive bajo `Más opciones`, pero si un valor avanzado cambia respecto al predeterminado, se muestra fuera como píldora `.cc-mini` incluso con el bloque plegado.
- **Impacto:** cero sobrecarga visual para novatos y cero «ajustes ocultos olvidados» para expertos.

### M9. Continuidad en 1 clic entre espacios con retorno seguro (`← Volver`)
- **Inspiración:** Adobe Express + Canva + OpenArt.
- **Traducción a OGS:** en `card-v-result`, `SpaceBoard` y `Library`, exponer acciones directas de puente (`Editar foto`, `Abrir en Designer`, `Animar plano`, `Usar como @Referencia`) que ejecutan `designer.doc.from_asset` o hidratan `composer` directamente y conservan una píldora `← Volver` al origen (como ya hace `Home` en [features/home.md](../features/home.md)).
- **Impacto:** une `Studio`, `Create`, `Tools` y `Designer` como estancias fluidas de un mismo taller.

### M10. Geometría adaptativa PC ↔ Tablet ↔ Móvil (*Bottom-Sheet* de pulgar)
- **Inspiración:** Canva (móvil vs. PC) + Higgsfield (flujo táctil).
- **Traducción a OGS:** bajo `760 px` o puntero `coarse`, conservar idénticos comandos y tokens (`--surface`, `--panel-line`, `--shadow-pop`), mutando solo el contenedor: `ToolDock` y barra contextual bajan a carrusel táctil (`≥ 44 px`), mientras `ChipPop`, `PropertiesModule` y ajustes de herramienta abren como **hojas inferiores (*bottom sheets*)** de dos paradas (media altura viendo el lienzo; alta al arrastrar), con zoom/pan de dos dedos.
- **Impacto:** arrancar ideas con el pulgar en móvil y rematarlas con precisión en PC dentro de la misma lógica mental.
