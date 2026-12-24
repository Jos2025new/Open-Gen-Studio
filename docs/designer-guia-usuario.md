# Guía del Designer

Guía para quien usa el Designer, sin rutas de código. Los nombres de botones y ajustes van en inglés, tal como salen en pantalla. Cada herramienta enlaza a su ficha técnica por si necesitas el detalle exacto de un ajuste: [[designer-controles/README]] (herramientas) y [[designer-tecnico]] (cómo está hecho). Esta guía describe lo que el código permite; no se ejecutó la app para escribirla.

## Índice

- [[#Crear y abrir un documento]]
- [[#El lienzo]]
- [[#La barra superior]]
- [[#Ajustes de una herramienta]]
- Herramientas: [[#Edit (mover y editar)]], [[#Pan (mover la vista)]], [[#Select pixels (selección)]], [[#Eyedropper (cuentagotas)]], [[#Fill (cubo)]], [[#Gradient (degradado)]], [[#Brush (pincel)]], [[#Eraser (borrador)]], [[#Lineart (línea artística)]], [[#Ruler (regla de trazos)]], [[#Text (texto)]], [[#Formas y líneas]]
- [[#Drawing y Design]]
- [[#Capas]]
- [[#Selección]]
- [[#Efectos]]
- [[#Tamaño del lienzo]]
- [[#Menú del objeto y recorte]], [[#Cuchillo y Shape Builder]], [[#Páginas del documento]], [[#Plantillas y paletas]], [[#Reglas, guías y cuadrícula]]
- [[#Exportar y guardar en Library]]
- [[#Atajos de teclado]]
- [[#Consejos]]

## Crear y abrir un documento

Un documento del Designer es una página con capas. Cada conversación guarda sus propios diseños.

- **Nuevo**: pulsa `New document` (el botón `+` de la barra superior) y elige un tamaño: Square 1:1 (1080 × 1080), Portrait 4:5 (1080 × 1350), Story 9:16 (1080 × 1920), Landscape 16:9 (1920 × 1080), Poster 2:3 (1200 × 1800) o A4 portrait (2480 × 3508, 300 dpi). Si todavía no hay ningún diseño, la pantalla "Start a design" muestra esos mismos tamaños.
- **Cambiar de documento**: pulsa `Choose canvas`, la píldora con el nombre del diseño. Se despliegan las miniaturas de todos los diseños de la conversación; un clic abre uno. Se queda desplegada hasta que la cierres.
- **Traer una imagen**: `Import image` abre un selector de archivos. Acepta PNG, JPEG, WebP, GIF, SVG, HEIC, HEIF y EPS. Cada imagen se coloca como una capa. Un SVG se abre como un diseño nuevo con sus formas editables. Si un archivo no se puede leer, un aviso dice por qué.
- **Traer imágenes del chat**: si el chat tiene imágenes que aún no están en un diseño, aparece un selector para importarlas, "As layers of one" (todas en un diseño) o "Each as a design" (un diseño por imagen).

Un documento nuevo se pinta en modo Drawing (ver [[#Drawing y Design]]). Detalle técnico: [[designer-tecnico#Importar y exportar]].

## El lienzo

- **Zoom**: los botones `Zoom in` y `Zoom out`, o escribe un porcentaje en el campo `Zoom percent` y pulsa Enter (de 5 % a 3200 %). `Fit canvas` ajusta la página a la pantalla.
- **Mover la vista**: con la herramienta Pan, o manteniendo Espacio y arrastrando. Con las flechas del teclado, si no hay nada elegido, también se desplaza la vista.
- **Reglas y guías**: el botón de reglas (o Shift+R) muestra reglas en los bordes. Arrastra desde una regla para sacar una guía; las guías se guardan con el documento y sirven de imán al mover.
- **Ayuda de la herramienta**: una línea sobre el lienzo explica la herramienta activa. El botón `?` de los controles de vista la oculta o la vuelve a mostrar.
- **Panel derecho**: el botón `Show or hide right panel` lo oculta. Ver [[#Capas]].

## La barra superior

De izquierda a derecha:

- **Menú `Document ▾`**: agrupa `New document…`, `Import image / SVG…`, `Canvas size`, `Save to Library` y `Export…` (y muestra el estado de prueba de color si está activo).
- **`Undo` y `Redo`**: deshacer y rehacer. Si aparece "History trimmed", los pasos más viejos se descartaron para no gastar memoria.
- **Guías y reglas (`Guides & rulers`)**, zoom y centro de estado (`[☰•]` `Status` / `This session`).
- Un chip `Selection` aparece cuando hay una selección de píxeles y usas otra herramienta; trae `Deselect`.

## Ajustes de una herramienta y panel inspector

Cada herramienta tiene sus ajustes en dos sitios:

1. **La barra rápida** encima de las herramientas, con lo más usado. A la izquierda dice qué herramienta está activa y sobre qué capa actuará el próximo gesto ("Brush → Layer 2", por ejemplo).
2. **El inspector modular lateral** (rail etiquetado de 6 módulos esenciales: `Navigator`, `Layers`, `Adjust`, `Fx`, `AI Tools`, `Uploads`, más el botón `+` para añadir módulos opcionales como `Properties`, `Tool`, `Color` y `Transform & Page`). En móvil (`≤ 767 px`) se presenta como hoja inferior (`MobileBottomSheet`).

Cuando eliges un texto o una forma, la barra rápida y la tira contextual cambian para editar ese objeto en lugar de los ajustes de la herramienta. Los ajustes completos de la capa elegida están en `Properties`.

Todos los campos numéricos son deslizadores: arrastra, escribe un valor o usa la rueda del ratón para mover un paso. Los colores abren un selector con plano, canales (`HSLA` o `RGBA`), campo `Hex`, una lista `Recent` y otra `Saved` (el botón `Save` guarda el color actual; clic derecho en uno guardado lo borra). Algunos colores aceptan también transparencia con el canal `A`.

Qué ajustes existen en cada barra: [[designer-controles/README]]. Superficies: [[designer-tecnico-2#Superficies de la interfaz]].

## Edit (mover y editar)

**Qué hace**: elige, mueve, gira y alinea. **Cuándo usarla**: para recolocar lo que ya dibujaste. Tecla: V.

- `Edit` tiene dos modos: `Object` (elige un trazo o una forma dentro de una capa) y `Layer` (elige la capa entera). `Object` se desactiva si la capa activa no tiene trazos ni formas editables.
- `Auto-select`: al hacer clic en el lienzo, elige lo que haya bajo el puntero sin pasar por la lista de capas.
- Ctrl-clic añade a la elección. Arrastrar sobre un hueco dibuja una marquesina para elegir varias cosas a la vez.
- `Snap`: el imán. Mientras mueves, los bordes y centros se pegan a los de la página, a otras capas y a las guías. Mantén Alt al arrastrar para mover libremente. Ver [[#Capas]] para más detalle.
- `Align`: alinea lo elegido respecto a la página, la selección u otro elemento (`Relative to`), con diez botones de alineación y dos de reparto (`Even horizontal gaps`, `Even vertical gaps`, desde tres elementos).
- `Transform`: `Mirror left ↔ right`, `Mirror top ↕ bottom`, `Rotate 90° right`, `Rotate 90° left`, `Rotate 180°`.
- Doble clic en una forma entra en su edición: tiradores de esquinas y tamaño, o nodos si es un camino. `Esc` o `Done` sale.
- Las flechas del teclado mueven lo elegido 1 px (Shift: 10 px).

Técnico: [[alinear-editar]]; atajos y acciones: [[alinear-editar]]; arquitectura: [[designer-tecnico#Edit y Pan]].

## Pan (mover la vista)

**Qué hace**: arrastra el lienzo para moverte por él; no cambia el diseño. **Cuándo usarla**: al hacer zoom. Tecla: H. También vale mantener Espacio con cualquier otra herramienta. No tiene ajustes.

Técnico: [[navegacion-zoom]]; [[designer-tecnico#Edit y Pan]].

## Select pixels (selección)

**Qué hace**: marca una zona de píxeles para trabajar solo en ella. **Cuándo usarla**: para borrar, rellenar, copiar a otra capa o mover una parte de una imagen. Tecla: M.

- `Shape`: `Rectangle`, `Lasso` (a mano alzada) o `Magic wand` (elige por color parecido).
- Solo para `Magic wand`: `Tolerance` (cuánto color parecido entra), `Expand` y `Smooth` (agrandar y suavizar el borde), `Mode` (`New`, `Add`, `Subtract`) y `Sample` (`Active layer` o `All layers`).
- Mantén Shift para sumar a la selección y Alt para restar, con cualquier forma.
- Botones: `Deselect`, `To layer` (los píxeles elegidos pasan a una capa nueva), `All`, `Invert`, `Grow / shrink` con `Grow` y `Shrink`, `Delete` (borra los píxeles elegidos de la capa ráster activa) y `Fill` (rellena con el color y la opacidad del pincel, en una capa nueva). `Grow / shrink`, `All`, `Invert`, `Delete` y `Fill` solo salen en la pestaña `Tool`.
- Con la herramienta Edit puedes arrastrar dentro de la selección para mover los píxeles.

Ver [[#Selección]]. Técnico: [[seleccion]]; [[designer-tecnico#Selección de píxeles]].

## Eyedropper (cuentagotas)

**Qué hace**: toma el color visible bajo el clic y lo deja como color del pincel. **Cuándo usarla**: para repetir un color que ya está en la imagen. Tecla: I. También funciona Alt-clic con el pincel o el cubo. El ajuste `Picked` muestra el color tomado.

Técnico: [[cuentagotas]]; [[designer-tecnico#Cuentagotas, cubo y degradado]].

## Fill (cubo)

**Qué hace**: rellena una zona de color parecido en una capa nueva. **Cuándo usarla**: para colorear áreas cerradas. Tecla: G (comparte botón con Gradient).

Ajustes: `Color`, `Opacity`, `Threshold` (cuánto color parecido se rellena) y, en la pestaña `Tool`, `Expand` y `Smooth` del borde.

Técnico: [[relleno]]; [[designer-tecnico#Cuentagotas, cubo y degradado]].

## Gradient (degradado)

**Qué hace**: pinta una transición de color arrastrando de un punto a otro. **Cuándo usarla**: fondos, sombras suaves. Tecla: U. Shift al arrastrar fija la dirección en pasos de 45°.

Ajustes: `Shape` (`Linear` o `Radial`), `Color`, `To` (`Second color` o `Transparent`), `Second` (el segundo color) y `Opacity`. En la pestaña `Tool` también `Reverse` y el botón ⇄ que intercambia los dos colores.

Técnico: [[degradado]]; [[designer-tecnico#Cuentagotas, cubo y degradado]].

## Brush (pincel)

**Qué hace**: pinta píxeles en una capa ráster, con punta, textura y presión del lápiz. **Cuándo usarla**: ilustración y retoque. Tecla: B. Si la capa activa no admite pintura, pinta en su propia capa `Paint`.

Ajustes rápidos: `Paint mode` (`Drawing` o `Design`, ver [[#Drawing y Design]]), `Color`, `Size` (1 a 240 px), `Opacity`. En la pestaña `Tool`: ayudas de tamaño, `Texture` (`None`, `Paper`, `Canvas`, `Grain`) con `Texture strength`, `Taper start` y `Taper end`, `Stabilize` y `Smoothing`, `Blend` (`Normal`, `Multiply`, `Screen`, `Overlay`, `Darken`, `Lighten`), `Tip` (`Hard`, `Firm`, `Soft`, `Airbrush`), `Hardness` y `Mirror` (refleja el trazo en el eje vertical central).

Si usas lápiz con presión, la presión cambia tamaño y densidad. Sin lápiz, la presión se simula a partir de la velocidad de la mano; hay un ajuste de `Speed influence`. Las imágenes colocadas o generadas están protegidas del pincel hasta que actives `Allow painting on this image` en `Properties`.

Técnico: [[pincel]]; [[designer-tecnico#Pincel y borrador]].

## Eraser (borrador)

**Qué hace**: borra píxeles de una capa ráster. **Cuándo usarla**: corregir trazos o recortar una imagen. Tecla: E. Solo actúa sobre una capa ráster visible y desbloqueada; si no, la herramienta se desactiva y su consejo dice por qué. Comparte ajustes con el pincel salvo `Color` y `Blend`.

Técnico: [[pincel]]; [[designer-tecnico#Pincel y borrador]].

## Lineart (línea artística)

**Qué hace**: dibuja trazos vectoriales con presión que sigues pudiendo editar. **Cuándo usarla**: rotulado, líneas limpias. Tecla: P.

- `Mode`: `Draw` (trazos nuevos) o `Edit` (cambiar los existentes; `Influence` controla cuánto se contagia al deformar).
- Ajustes del trazo: `Size`, `Color`, `Opacity`, `Pressure thinning`, `Smoothing`, `Streamline`, `Texture` (`Solid ink`, `Pencil grain`, `Chalk`, `Dry bristle`; con textura salen `Spacing`, `Jitter` y `Seed`), `Taper start` y `Taper end`.
- Alt al arrastrar dobla un trazo existente.

Técnico: [[lineart]]; [[designer-tecnico#Lineart y Ruler]].

## Ruler (regla de trazos)

**Qué hace**: coloca una guía que el pincel puede seguir. **Cuándo usarla**: líneas rectas, elipses o perspectiva. Tecla: K.

Ajustes: `Ruler` (`Straight`, `Ellipse`, `Perspective`), `Vanishing points` (`One` o `Two`, solo en perspectiva), `Snap brush to ruler` (los trazos del pincel siguen la guía) y `Clear ruler`. Mientras la regla está colocada, Brush y Eraser ofrecen `Follow stroke ruler`.

Técnico: [[regla]]; [[designer-tecnico#Lineart y Ruler]].

## Text (texto)

**Qué hace**: crea una capa de texto. **Cuándo usarla**: títulos, rótulos. Tecla: T. Haz clic en el lienzo y escribe.

Ajustes: `Font` (Inter, Grotesk, Serif, Display, Condensed, Mono), `Size`, `Weight`, `Color`, `Align` y, en la pestaña `Tool`, `Line` (interlineado) y `Spacing` (entre letras). Estos ajustes valen para el **texto siguiente**; un texto ya creado se cambia en `Properties` (texto, fuente, tamaño, peso, color, alineación). Hoy el interlineado y el espaciado de un texto ya creado no se pueden editar.

Técnico: [[texto]]; [[designer-tecnico#Text]].

## Formas y líneas

**Qué hace**: crea formas vectoriales editables. **Cuándo usarla**: logotipos, iconos, marcos, flechas. Diez herramientas (valores de herramienta; la interfaz las agrupa en tres botones): Rectangle (R), Ellipse (O), Polygon, Star, Sector, Arc, Chord, Line (L), Curve y Arrow. Las que no traen letra no tienen tecla. Cada forma se dibuja dentro de la capa activa si es vectorial, visible y sin bloquear, encima de sus formas, y queda elegida como objeto; si la capa activa no puede recibirla (imagen, texto, oculta, bloqueada), se crea una capa vectorial nueva y las siguientes formas van en ella.

Ajustes comunes: `Fill` (con casilla `No fill`; no en las líneas), `Stroke` (con `No stroke`), `Width`; en la pestaña `Tool`, `Join`, `Miter limit`, `Cap`, `Dashes`, `Dash offset` y `Stroke behind fill`. Propios: Rectangle tiene `Rx`, `Ry` y `Sharp corners` (esquinas redondeadas o rectas); Polygon y Star, `Sides` y `Round`; Star, además, `Inner`; Sector, Arc y Chord, `From` y `To` (ángulos); Curve, `Bend`. Shift al arrastrar hace la caja cuadrada o fija la dirección de la línea en pasos de 45°.

Una forma ya creada se edita con Edit: elige la forma y cambia `Fill`, `Stroke`, `Blur`, y en `Stroke` las puntas `Start arrow` y `End arrow` (`None`, `Triangle`, `Open arrow`, `Circle`, `Square`, `Bar`). `Edit shape` o doble clic muestra tiradores; en un camino, nodos (`Cusp`, `Smooth`, `Symmetric`) con `Break`, `Join`, `Delete segment`, `Make line`, `Make curve` y `Delete node`. `Convert to path` convierte una forma en nodos editables. Todos los ajustes de una forma están en la pestaña `Properties`, salvo los degradados, las puntas de flecha y `Shape`.

Técnico: [[formas]]; forma elegida: [[tira-contextual]]; [[designer-tecnico#Formas y líneas]].

## Drawing y Design

Brush y Eraser tienen dos modos de pintar, que eliges con `Paint mode`:

- **Drawing**: el trazo va directo a los píxeles de la capa, como en Krita, GIMP o Photoshop. No hay límite de trazos. Es el modo de los documentos nuevos.
- **Design**: los trazos quedan editables (se pueden elegir y mover con Edit) hasta un límite de 64 trazos o 8192 segmentos por capa; al llegar, la capa se aplana en un solo paso de deshacer y un aviso te deja `Cancel` o `Continue`. Bajo la capa se ve `n/64 strokes · m/8192 segments`.

Si pintas en Drawing sobre una capa que aún tiene trazos editables, el Designer pregunta qué hacer: aplanar, pasar a Design o crear una capa nueva. "Don't show again" recuerda la elección; cerrar la pregunta no hace nada. El imán (`Snap`) recuerda por separado sus ajustes en cada modo.

Técnico: [[designer-tecnico-2#Pregunta de Dibujo o Diseño]]; [[designer-tecnico#Visión general]].

## Capas

El panel derecho tiene tres pestañas: `Properties` (la capa elegida), `Tool` y `Layers` (solo la lista). Se puede ensanchar arrastrando su borde.

- **Tipos**: Raster (píxeles), Vector (formas y Lineart), Text y FX (filtros y efectos). El botón `+` de la lista crea `Raster`, `Vector` o `Text`; las capas FX salen del menú de efectos.
- **Elegir**: clic; Ctrl-clic suma; Shift-clic elige un rango.
- **Por fila**: ojo para mostrar u ocultar, candado para bloquear. Doble clic en el nombre para renombrar (Enter acepta, Esc cancela). Arrastra una fila para reordenarla.
- **Apariencia**: `Opacity` y `Blend` (16 modos, de `normal` a `luminosity`) de la capa elegida. En `Properties` también `X`, `Y`, `W`, `H`.
- **Acciones**: duplicar, `Operations` (operaciones de imagen sobre una capa ráster; el resultado va encima), subir y bajar, borrar, y el menú `More layer actions` con `Merge down` (Ctrl+E), `Rasterize layer`, `Group layers` (Ctrl+G) y `Ungroup this folder`.
- **Carpetas**: agrupa dos o más capas; el ojo, el candado y el clic actúan sobre todas.
- **Capa con píxeles ilegibles**: se marca en la lista; un clic reintenta leerla. Hasta entonces el Designer no la sobrescribe con píxeles en blanco.

Técnico: [[designer-tecnico-2#Panel derecho]]; acciones: [[capas]]; modelo: [[designer-tecnico#Visión general]].

## Selección

Hay tres selecciones distintas:

1. **Capas**: con Ctrl-clic o Shift-clic en la lista. Edit en modo `Layer` actúa sobre ellas.
2. **Objetos** dentro de una capa: con Edit en modo `Object`, clic o marquesina sobre trazos y formas.
3. **Píxeles**: con Select pixels. Se puede invertir (Ctrl+Shift+I), seleccionar todo (Ctrl+A), quitar (Ctrl+Shift+A o Esc) y pasar a capa (Ctrl+J). Deshacer y rehacer devuelven también la selección que había.

Seleccionar nunca guarda ni cambia el diseño por sí solo. Delete borra lo que corresponda: el nodo elegido, los píxeles seleccionados o los objetos elegidos.

Técnico: [[designer-tecnico#Estado del store]]; descripción de comportamiento: [designer-selection](features/designer-selection.md).

## Efectos

Los filtros y efectos son capas FX: no tocan los píxeles originales y se pueden quitar o reordenar. Menú del pie del panel: `Filters and effects` con `New filter layer`, `New effect layer` y cada tipo suelto.

- `Applies to`: `Layer below` (solo la capa de debajo) o `Everything below`.
- Filtros: Brightness, Contrast, Saturation, Hue, Grayscale, Sepia, Invert, Levels, Curves. Efectos: Blur, Glow, Drop shadow, Lens flare.
- En una pila, cada operación se puede apagar (`Turn off`), subir o bajar (se aplican de abajo arriba) y quitar (`Remove`, con confirmación). `Add filter` / `Add effect` añade otra.

Los rangos de cada parámetro están en el inventario. Técnico: [[fx]]; [[designer-tecnico#Capas FX]].

## Tamaño del lienzo

El botón `Canvas size` de la barra superior (muestra el tamaño actual) abre un panel con `W` y `H` (de 1 a 8192 px), `Keep ratio`, una cuadrícula `Anchor` que decide dónde se queda la página actual dentro de la nueva, `Trim to content` (reduce la página a lo visible) y `Apply`. Cambiar el tamaño mueve las capas, no las recorta ni las reescala, y se deshace en un solo paso. Una selección de píxeles se descarta porque ya no encaja.

Técnico: [[designer-tecnico#Límites de recursos]]; [[designer-tecnico-2#Popovers]].

## Menú del objeto y recorte

**Qué hace**: el clic derecho sobre una forma abre un menú con lo que se hace con un objeto. **Cuándo usarlo**: ordenar, combinar, recortar y reutilizar formas sin buscar el botón. Para varias formas, elígelas antes con Edit y Shift+clic.

- `Arrange`: `Bring to front`, `Bring forward`, `Send backward` y `Send to back`.
- `Clipping` (con 2 o más objetos): `Clip with object below` usa el objeto de abajo como máscara del elegido, `Clip with top object` usa el de arriba, `Release clipping` lo suelta. La máscara no se pinta; solo recorta. Sale igual al exportar a SVG.
- `Boolean` (2 o más formas de la misma capa): `Union`, `Subtract`, `Intersect`, `Exclude` y `Divide`, más `Shape Builder`. Si eliges formas de capas distintas, el menú lo avisa.
- `Group` y `Ungroup`.
- `Copy` abre `Copy object`, `Copy as PNG`, `Paste object`, `Copy properties` y `Paste properties` (`All`, `Fill`, `Stroke`, `Effects`: el desenfoque).

**Portapapeles.** Manda el del sistema, como en Illustrator e Inkscape. Copiar un objeto deja su SVG como texto: un editor de texto o un programa que acepte SVG pegado lo recibe así. `Copy as PNG` deja una imagen con el trazo y el desenfoque enteros. Ctrl+V (o `Paste object`) pega lo que haya: una imagen como capa, un SVG de OGS o de otra app como formas editables, y otro texto no hace nada. La copia cae 12 px desplazada si el original se ve, o en el centro de la vista si no; Ctrl+Shift+V pega en el mismo sitio. Ctrl+D duplica las formas elegidas y, si mueves la copia, el siguiente Ctrl+D repite ese desplazamiento; sin formas elegidas duplica la capa activa. Ctrl+Alt+V pega todas las propiedades copiadas.
- `Change object…` sustituye la forma por una imagen de Assets: primero las de la sesión, de la más nueva a la más vieja; `More…` muestra el resto. `Save to Assets` guarda lo elegido en la Library.
- `Flip`: `Flip horizontal` y `Flip vertical`. `Align`: izquierda, centro, derecha, arriba, medio y abajo, respecto a la página (un objeto) o a la selección (varios).
- `Select same stroke cap and join` elige todas las formas con el mismo remate y unión de trazo.
- `Lock object` y `Hide object` bloquean u ocultan lo elegido; `Lock layer` y `Hide layer` hacen lo mismo con su capa.
- Atajos: Ctrl+7 crea la máscara de recorte (la forma de arriba recorta) y Ctrl+Alt+7 la suelta. La barra que aparece al elegir 2 o más formas ofrece también `Clip` en su flecha.
- Teclado: el menú se abre con el foco en la primera entrada; ↑ y ↓ se mueven, Enter ejecuta, → abre un submenú y ← lo cierra.

Al editar nodos, un clic en espacio vacío termina la edición; arrastrar sigue haciendo marquesina. Con Shift o Ctrl pulsado, el clic no sale de la edición.

Técnico: [designer-menus](features/designer-menus.md).

## Cuchillo y Shape Builder

- `Knife` (Shift+K): arrastra una línea sobre los objetos elegidos (si no hay, sobre la capa activa) y los corta en un solo paso; Shift fuerza línea recta. Con `Cut the document` la línea parte la página en dos documentos. `Gap` deja un hueco entre las piezas (el mismo valor que el modo Cut de la edición de nodos).
- `Shape Builder` (Shift+M): con las formas elegidas (de una o varias capas), arrastra sobre las zonas para unirlas (`Merge`) o borrarlas (`Delete`; Alt invierte el modo un momento); una caja sobre espacio vacío elige formas. Sin formas elegidas, trabaja con las de la capa activa. El color sale del objeto de arriba, el de abajo o el color actual. No deja fragmentos finos sueltos. Escape sale.

## Páginas del documento

Arriba a la derecha de la page activa hay dos iconos: `+` añade una page nueva y `…` abre el menú de page (`Rename`, `Size, preset & template…`, `Duplicate`, `Move / resize pages`, `Fit to content`, fondo transparente, `Copy page as PNG` y `Delete page` con deshacer). El menú `Document` de la barra superior agrupa las acciones del documento (`New document…`, `New document like this`, `Properties`, `Copy document`, `Duplicate` y `Delete document` con confirmación a la papelera).

## Plantillas y paletas

- `Save as Template` guarda el documento en la Library; `New > From template` abre una copia (cada plantilla muestra su miniatura y su tamaño de página, también en la lista de plantillas de guías). Las guías también se guardan como plantilla (`Save guides as template`, en el menú de reglas y guías o en `Guides & rulers`) y se aplican a otro documento.
- Selector de color: bajo `Hex` aparecen secciones plegables: `Document colors` (los colores que ya usa el documento, sin repetir), `Brand` (los tokens de tu kit de marca, si hay uno en uso) y una sección por paleta, incorporada o guardada. Las secciones abiertas se recuerdan. Ya no hay «paleta activa».
- Paletas: en `Color` aparecen todas, cada una con su menú `…`: `Apply to document`, `Apply to layer`, `Apply to selection` (solo las formas elegidas), `Edit`, `Rename`, `Delete` (pide confirmación) y `Export` (archivo `.gpl` de GIMP, Inkscape y Krita). `Edit` abre la paleta: `Add current color`, `Eyedropper` (si el navegador lo tiene), clic derecho para quitar un color y arrastrar para reordenar; `Save changes` la sobrescribe. `Palette from…` la extrae de una imagen, un asset o el documento y la guardas con nombre (guardar no cambia nada más). Los botones de `Apply palette to…` abren la lista de paletas para elegir cuál aplicar. Una paleta guardada **no es una marca**: no sustituye a tu kit de marca ni cambia los colores de las formas nuevas.
- En la Library, los filtros `Templates` y `Palettes` los listan. Cada tarjeta muestra su contenido: la página, las líneas de guía o las bandas de color. Su menú `⋮` actúa: una paleta, `Apply to document` y `Edit`; una plantilla de documento, `New from template`; una plantilla de guías, `Apply to document` (las dos `Apply` piden un diseño abierto en el Designer). `Remove` la borra.

## Reglas, guías y cuadrícula

Clic derecho sobre una regla o guía: `Guide properties…`, `Save guides as template`, `Delete guide` y `Clear all guides`. `Lock guides` bloquea mover/borrar (permite crear). En `Guides & rulers`: `Show grid`, `Grid spacing (px)` y `Snap to grid` (activa Snap). Las formas bloqueadas/ocultas no cambian al recolorear o vincular colores globales (actualizar un color ya vinculado sí las actualiza).

Técnico: [designer-menus](features/designer-menus.md); ver [[guias]].

## Exportar y guardar en Library

- `Save to Library`: elige `Image` para guardar un PNG con `Save`, o `Editable` para guardar el documento con sus capas. Si el documento ya está enlazado, el panel abre en `Editable`. Al guardar un documento enlazado, las capas que borraste salen también de la entrada; la versión anterior queda en `Versions`.
- `Export` o Ctrl/Cmd+Shift+E abre el panel. Elige para qué lo quieres o ajusta formato, área, tamaño y nombre. Puedes exportar PNG, JPG, WebP, SVG o PDF. «Logo / brand», iOS y Android descargan un ZIP con varios tamaños; «Add scale» crea tu propia lista (escala, sufijo y formato por archivo). «What to export» admite Canvas, Drawing only, Selected objects, Pixel selection y Layer.
- El panel va de arriba abajo: para qué, área (Canvas · Drawing · Selection · Layer), vista previa, tamaño (ancho, alto y DPI enlazados), fondo con «Transparent», nombre y formato. El engranaje junto a Format abre las opciones de ese formato: calidad (JPG/WebP), decimales/minificar/título (SVG), texto «Embed fonts / Convert to paths», papel, resolución de ráster y, en «Print shop», sangrado y marcas de corte (apagadas por defecto). En Chromium puedes elegir una carpeta de destino. Puedes guardar presets propios y borrarlos. El documento recuerda la última exportación y avisa si falta la capa o selección elegida.
- Si el archivo vectorial pierde algún efecto o supera un límite, revisa el aviso del panel. La selección de píxeles se conserva como imagen incrustada en SVG y PDF.

Técnico: [[designer-tecnico#Importar y exportar]].

## Pages, papelera y herramientas avanzadas

- **Pages (lienzo infinito):** pulsa `+` arriba a la derecha de la página para añadir una page (20 px a la derecha), o abre `… → Pages` para renombrar, duplicar (con o sin objetos), ajustar al contenido, cambiar fondo, activar **Clip view to pages**, ocultar páginas o pulsar **Edit pages** para mover/redimensionar páginas arrastrando en el lienzo. Los objetos pueden vivir fuera de cualquier página y cada cambio es un paso de `Ctrl+Z`. Exporta una página, todas o los objetos seleccionados desde la sección **Pages & Objects Export** del panel Exportar (compatible con `<inkscape:page>` y artboards de Illustrator en SVG).
- **Papelera de documentos:** borrar un documento lo mueve a **Trash** en el selector de documentos (`DocumentPicker`), desde donde puedes restaurarlo intacto o vaciarlo con confirmación.
- **Pathfinder y máscaras:** además de Union/Subtract/Intersect/Exclude/Divide, el menú suma **Trim**, **Minus Back**, **Crop**, **Outline**, **Divide objects below** (con una forma seleccionada) e **Invert clipping**.
- **Paletas, recoloreo y cuadrículas:** en Palettes puedes importar archivos `.gpl`/`.json`/hex y previsualizar/ajustar el mapa de **Recolor** antes de aplicarlo; en *Guides & rulers* puedes añadir cuadrículas de columnas/filas, definir cuadrícula por documento, cambiar el color de guías y crear guías desde la selección.

## Atajos de teclado

**Herramientas**: V Edit, H Pan, M Select pixels, I Eyedropper, B Brush, G Fill, U Gradient, P Lineart, E Eraser, R Rectangle, O Ellipse, L Line, T Text, K Ruler, Shift+M Shape Builder, Shift+K Knife. Polygon, Star, Sector, Arc, Chord, Curve y Arrow no tienen tecla.

**Generales**: Ctrl+S guardar, Ctrl+Z deshacer, Ctrl+Shift+Z o Ctrl+Y rehacer, Shift+R reglas y guías, Ctrl+G agrupar capas, Ctrl+E fusionar hacia abajo, Ctrl+A / Ctrl+Shift+A o Esc / Ctrl+Shift+I / Ctrl+J para la selección de píxeles, Ctrl+D duplicar, Ctrl+Shift+V pegar en el sitio, Ctrl+Alt+V pegar propiedades, flechas para mover (Shift: 10 px). Espacio mantenido desplaza la vista. Alt-clic con Brush o Fill toma un color. Los atajos no actúan mientras escribes en un campo.

**Nodos de un camino**: Shift+C / S / Y cambian el tipo de nodo; Shift+L / U vuelven rectos o curvos los segmentos; Shift+J y Alt+J unen; Shift+B rompe; Delete borra el nodo.

Tabla completa: [[atajos]]; [[designer-tecnico-2#Atajos]].

## Consejos

- Antes de pintar, mira la etiqueta de la barra rápida (qué capa cambiará). Si la herramienta aparece apagada, pasa el puntero: dice el motivo (capa bloqueada, oculta o de otro tipo).
- Para filtros no destructivos usa capas FX, no operaciones sobre la imagen.
- Para trazos que quieras seguir ajustando, pinta en Design o usa Lineart; para pintura libre, Drawing.
- Para una línea recta con el pincel, coloca una regla con Ruler y activa `Follow stroke ruler`.
- Alt mientras arrastras desactiva el imán en ese movimiento.
- Un texto con el interlineado equivocado hoy se rehace; no se puede editar después.
- Si aparece "History trimmed", deshacer ya no llega tan atrás.
