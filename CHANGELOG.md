# Changelog

Lo que ha cambiado en Open Gen Studio, de lo más nuevo a lo más antiguo y desde el punto de vista de quien la usa. Es un resumen: cada entrada enlaza al detalle por commit y por prueba en [docs/history/](docs/history/README.md), que es la fuente de verdad. Última entrada: [118](docs/history/118-web-research-chat-stabilization.md) (`v0.6.0+`, 2026-12-30).

> Las fechas son las del cierre de cada entrega (en `main` o en su rama de entrega). El historial completo, semana a semana, está en [docs/history/README.md](docs/history/README.md).

## En preparación (tras `v0.6.0`)

### Investigación web (`research_web`), plugins opcionales, Board `Searches` y estabilización de Chat/Proveedores (2026-12-30) · [118](docs/history/118-web-research-chat-stabilization.md)
- **Búsqueda web gratis sin claves + 4 plugins opcionales:** toggle `Web` apagado por defecto con cascada keyless (`Scaff → FreeSerp → Tavily keyless`), plugins opcionales en llavero/env (`LangSearch`, `Tavily`, `Exa`, `Consensus`, máx. 1 por consulta con fallback keyless y caché por huella `authFp`), resultados configurables (`8 | 12 | 16 | 20`), citas globales sin fantasma y contención `untrustedWeb` (bloqueo MCP/mutaciones y aprobación manual en Auto).
- **Board `Searches | Outline` y estabilización de proveedores:** tarjeta compacta en Chat, nueva pestaña `Searches` en Studio Board con árbol plegable por pregunta, enrutado inmutable fail-closed por turno (`TurnRoutingSnapshot`), diagnóstico trazable en `app.log` y pulido de Chat/Settings.

### Motor de intercambio SVG/PDF pro: texto editable, códigos paramétricos y gradientes `objectBoundingBox` (2026-12-29) · [117](docs/history/117-engine-interchange.md)
- **Texto SVG editable y round-trip lossless:** importar o pegar SVGs conserva `<text>`/`<tspan>` como capas de texto editables (`runs[]`, multilínea, alineación, enlaces y `transform`) con huella canónica `fp` en `data-ogs-text` que respeta ediciones externas y omite barras de subrayado/tachado (`data-ogs="text-deco"`).
- **QR/barras y gradientes `objectBoundingBox` sin rasterizar:** `docToSvg` e `importSvg` preservan `codeSpec` y el enlace `textLayerId` mediante `DOMParser`, dividen paths compuestos > 20k por subpath conservando huecos (`nonzero`/`evenodd`), soportan gradientes `objectBoundingBox` (default SVG 1.1/2) y corrigen `pathTransform`, rotación y paridad de trazo/dash en PDF buscable.

### Parametric Type Studio, QR & Barcode Studio y hub Tools (2026-12-29) · [116](docs/history/116-parametric-type-codes.md)
- **Parametric Type Studio (`.otf`):** crea, dibuja, vectoriza desde imágenes o importa fuentes `.ttf`/`.otf` (`U+0020–U+024F` + `€`), deriva todos los glifos en tiempo real con 8 ejes globales (`weight`, `width`, `slant`, `xHeight`, `contrast`, `roundness`, `serifSize`, `tracking`), exporta `.otf` e instálala directo en Designer/Library.
- **Parametric QR & Barcode Studio:** genera QR (ISO/IEC 18004, plantillas URL/Wi-Fi/vCard/Email/GS1 Digital Link) y códigos 1D (`Code 128`, `EAN-13`, `UPC-A`, `Code 39`, `ITF-14`) como capas vectoriales re-editables (`codeSpec`, undo atómico con etiqueta vinculada, importación externa y chunking de paths `<= 18 000` chars en canvas y SVG para conservar todos los paths QR como vectores editables al reimportar).
- **Hub lateral `Tools` y paridad de agente:** agrupa **AI Tools**, **Type Studio** y **QR & Barcode** bajo una barra de píldoras y acordeones en el Panel Rail, más los comandos `designer.code.insert_qr`, `designer.code.insert_barcode` y `designer.font.create_parametric`.

### Justificación y párrafo estilo Illustrator + paridad de texto del agente (2026-12-27) · [115](docs/history/115-text-justify-paragraph.md)
- **Justificación tipográfica y ajustes de párrafo:** 7 modos de alineación (`left`, `center`, `right`, `justify-left`, `justify-center`, `justify-right`, `justify-all`), popover `Justification…` (espaciado de palabras, letras, escala horizontal de glifo y última línea / palabra suelta) y sección plegable `Paragraph (pt)` (sangrías izquierda/derecha/primera línea y espacio antes/después), coherentes en lienzo, SVG, PDF/X-4 y PDF buscable (`TJ/Tc/Tz` en bloque único).
- **Paridad completa del agente en texto:** `designer.layer.add_text` y `designer.layer.set` soportan formato enriquecido por rango (`runs`), encabezados (`headingLevel`), listas (`listStyle`), sangría (`indent`), enlaces (`href`) y cambio de ancho de caja (`width`), y `designer.doc.read` expone el resumen tipográfico de cada capa de texto.

### PDF Studio local, formato enriquecido por selección y mejoras de Designer (2026-12-27) · [114](docs/history/114-pdf-studio.md)
- **PDF Studio 100 % local (sin recomprimir):** visor e inspector PDF integrado (`Page`, `Text`, `Info & Outline`), división por secciones o rangos, unión, reorden/rotación/duplicado/eliminación de páginas, sellos vectoriales, edición de metadatos, generación de índice (TOC) y 12 comandos `designer.pdf.*` para el agente.
- **Ida y vuelta editable y PDF buscable:** apertura de páginas PDF como capas editables en Designer y exportación de PDF multipágina con texto real seleccionable y fuente TrueType `Inter` embebida.
- **Formato enriquecido por selección y maquetación:** `B/I/U/S` aplicado por rango seleccionado (`runs[]`), `Scale content` al redimensionar páginas, `Arrange pages` en 5 disposiciones (`Side by side`, `Horizontal stack`, `Magazine spreads`, `Grid`, `Vertical stack`) y `Group by page`.

### MCP integrado con consentimiento granular y detección de claves de entorno (2026-12-26/27) · [112](docs/history/112-env-keys-mcp-consent.md), [113](docs/history/113-agent-mcp-install.md)
- **Soporte MCP (HTTP/SSE y `stdio` local):** conecta servidores MCP propios o de terceros alineados al protocolo `2026-07-28`, con consentimiento explícito al instalar/conectar/cambiar herramientas, verificación anti-rug-pull por llamada y 7 comandos `mcp.*` para el agente.
- **Detección rápida de claves:** botón `Detect` para importar claves ya configuradas en tu entorno local sin copiarlas a mano.

### Proveedores gratis en 1–2 clics, gateways locales y tus propias suscripciones (2026-12-26) · [110](docs/history/110-models-access-free-gateways.md), [111](docs/history/111-wave2-host-subscriptions.md)
- **Inicio sin fricción:** conexión guiada en un clic a **OpenRouter Free** (OAuth PKCE) y soporte para **NVIDIA NIM**.
- **Gateways locales y tus suscripciones:** conecta modelos locales compatibles con OpenAI (**Ollama**, **LM Studio**, **vLLM** en loopback) y reutiliza tus cuentas activas de **Claude**, **Codex** o **Antigravity** desde **Settings → Models & Access**.

### Studio Board pizarra, propiedades de documento/página y aceleración GPU opcional (2026-12-24/25) · [107](docs/history/107-agent-commands-desktop-gpu.md), [108](docs/history/108-studio-board-whiteboard-nodes.md), [109](docs/history/109-doc-pages-props-outline.md)
- **Aceleración GPU opcional (`Auto / GPU / CPU`):** aprovecha la GPU dedicada en escritorio (Windows/Linux) para capas, modos de fusión y efectos en Designer.
- **Studio Board renovado:** Designer embebido en modo pizarra vectorial con lienzo infinito y borrador vectorial, Nodes embebido con historial compartido y exportación simple multipágina.
- **Propiedades semánticas y Outline jerárquico:** metadatos de documento, roles de página (`cover`, `toc`, `section`, `body`, `appendix`, `back-cover`) sincronizados con el panel `Outline` y marcadores PDF.

### Projects, importación de documentos, perfiles de chat y Export Pro (2026-12-21 a 2026-12-24) · [100](docs/history/100-projects-documents-browse-save-recovery.md)–[106](docs/history/106-studio-icons-sidebar.md)
- **Projects y Documents:** organiza sesiones, assets, Library y archivos (`PDF`, `DOCX`, `MD`, `TXT`, `SVG`) por proyecto, con gestor `Browse`, recuperación de guardado y comandos `projects.*` / `documents.*` para el agente.
- **Perfiles de chat, presets y pulido UX:** nuevos presets de documento (incluido A4 300 dpi), importación ZIP, mejoras de Export Pro, barra lateral y accesibilidad visual.

### Desktop Tauri v2, Settings centrado, Sidebar redimensionable, Welcome launcher y README bilingüe (2026-12-19/20) · [099](docs/history/099-desktop-tauri-settings-welcome-seo.md)
- **Instaladores de escritorio (Tauri v2):** servidor local autónomo sin Vite (`server/standalone.mjs`) y empaquetado con Node 22 + `sharp` para **Windows** (`.exe` NSIS / `.msi`) y **Linux** (`.AppImage` / `.deb`), con workflow automático en GitHub Actions.
- **Settings centrado y accesible:** diálogo modal centrado con redimensionamiento lateral (ya no se cierra al cambiar pestaña ni al escalar el texto) y layout responsive que evita aplastamientos o recortes al 150–200 % y en móvil.
- **Sidebar más amplio y redimensionable:** ancho expandido por defecto +8 % (`16.25rem`) con tirador derecho y persistencia en `localStorage`.
- **Accesibilidad por teclado y guía de inicio:** atajos `Ctrl` + `+` / `-` / `0` para escalar el tamaño de texto fuera del lienzo de Designer, y `WelcomeModal` en 3 pestañas (`Quick setup` con tema, `Highlight colour` y tamaño de texto; `How it works`; `Start creating` con acceso directo a Chat, Node Canvas, Designer y Quick Generate).
- **Documentación y SEO:** `README.md` principal en inglés (con `README.es.md` en español) y plantillas de issues en `.github/ISSUE_TEMPLATE/`.

## v0.6.0 — Diciembre 2026

### Designer: Rich Text, Outline navegable, PDF interactivo y Layers móvil estilo ibisPaint (2026-12-19, `task/rich-text`) · [098](docs/history/098-designer-rich-text-outline-pdf.md)
- **Texto enriquecido y Auto-Markdown en vivo:** encabezados `H1–H6`, negrita, cursiva, subrayado y tachado (`B/I/U/S`), listas con viñetas, numeradas y checklists (`- [ ]` / `- [x]`) con casillas clicables directo en modo `Edit`, sangría por línea (`Tab` / `Shift+Tab`) y enlaces externos (`https://`, `mailto:`) o internos entre páginas (`#page:`).
- **Barra contextual unificada:** las acciones de texto y ráster se unifican en la tira inferior (`ContextStrip`) con prioridad tipográfica en modo `Edit`; `autoSelect` queda activo por defecto y facilita arrastrar cajas pequeñas.
- **Panel `Outline` y PDF interactivo:** nueva pestaña `Layers | Outline` que lista los encabezados por página y centra la cámara al hacer clic; al exportar PDF se emiten enlaces clicables (`/Annot /Subtype /Link`) y marcadores (`/Outlines`) con soporte Unicode completo.
- **Móvil renovado (`Layers`, `MobileBottomSheet` y `Color Picker`):** panel `Layers` de 2 columnas con acabado *frosted glass*, menú compacto `+ Add`, `Merge down` y `Group/Ungroup` visibles en la barra inferior; `MobileBottomSheet` con arrastre libre de altura sin rebote, plegado rápido en `×` conservando la barra `Panels` y memoria de estado; `Color Picker` con fondo transparente para evaluar colores reales sobre el lienzo y valores `H/S/L/A` alineados junto a cada deslizador.

### Designer: Viewport estilo Blender, Toolbox personalizable, Elements 2×2 y Color Picker 3 pestañas (2026-12-18/19, `task/viewport-modes`) · [097](docs/history/097-designer-viewport-blender.md)
- **Modos de viewport no destructivos:** cápsula `Wireframe | FX | Overlays | Ruler` estilo Blender que cambia la vista sin tocar el documento ni las exportaciones; imán de snap y estabilizador de trazo contextuales.
- **Barra superior móvil de 1 fila:** topbar flotante y traslúcida (`← 📄 | Designs` a la izquierda; `↶ ↷`, control contextual, `Viewport %` con zoom integrado y `☰` a la derecha) sin segunda fila.
- **Toolbox personalizable y `Tools` categorizado:** botón `⋮` para elegir disposición (`Bar`, `Left`, `Right`), tamaño en escritorio, fijar herramientas y reordenar por arrastre o teclado; `Create` y `Chat` accesibles directo desde la toolbox móvil; popover `Tools` agrupado por categorías (`Draw · Vector · Select · Rulers · View`).
- **Elements 2×2 y Color Picker 3 pestañas:** formas básicas en 4 columnas con drag-and-drop al lienzo, colecciones 2×2 con navegación interna (`Flowchart`, `Block diagrams`, `Arrows`, `Decorative`) y selector de color en 3 pestañas (`Sliders | Picker | Palettes`).

### Designer: herramienta `Elements`, Frames & Layouts y arquitectura de 3 zonas (2026-12-18) · [095](docs/history/095-ui-audit-frames-layouts.md), [096](docs/history/096-designer-elements.md)
- **Biblioteca `Elements`:** acceso directo en 1 clic a formas geométricas, elementos decorativos y colecciones vectoriales propias con captura desde el lienzo (`+ Add selected`), guardado en Library e importación desde `.svg` o `.json`.
- **Panel `Frames & Layouts` y 3 zonas:** presets de formato/página integrados y auditoría pantalla a pantalla para limpiar solapamientos en móvil (`≤ 767 px`), Omnicanvas, Studio Hub, Composer, Settings y Command Palette.

### Navegación unificada `Studio | Create | Library`, Composer cápsula y bottom sheets móviles (2026-12-17/18, `task/nav-hub`) · [094](docs/history/094-2026-12-W51-nav-hub-movil-desktop-y-auditoria.md)
- **Tres pilares unificados:** navegación consistente **`Studio | Create | Library`** en la barra inferior móvil (`MobileHubBar`) y el rail lateral de escritorio, con Hub compartido (`Recents | Projects | Browse`) y vista `Gallery | Collections`.
- **Composer en cápsula y bottom sheets nativos:** cuadro de entrada compacto de 1 línea expandible en móvil y escritorio (chip de medio descartable, píldoras `Auto / Options / Models` y menú `+` en acordeón); popovers amplios convertidos automáticamente en *bottom sheets* táctiles en móvil.

### PDF/X-4 multipágina, `ExportPanel` y estilos visuales (2026-12-16) · [092](docs/history/092-2026-12-W50-b4-export-pdfx4-multipage.md), [093](docs/history/093-2026-12-W51-auditoria-nodal-visual-styles-limpieza.md)
- **PDF/X-4 multipágina:** exportación de documentos con varias mesas de trabajo a PDF/X-4 manteniendo preflight, sangrado y perfiles de color, junto con mejoras en `ExportPanel`.
- **Estilos visuales (`visual-styles`):** integración de estilos de captura y acabados visuales listos para usar en el flujo creativo.

### Designer: páginas infinitas, Papelera, blindaje multipágina y menús de objeto (2026-12-13 a 2026-12-15) · [089](docs/history/089-2026-12-W50-designer-menus.md), [090](docs/history/090-2026-12-W50-pages-trash-lote7.md), [091](docs/history/091-2026-12-W50-designer-kiss-p0.md)
- **Páginas infinitas y Papelera:** lienzo multipágina al estilo Inkscape con `PagesStrip`, intercambio SVG (`<inkscape:page>` y artboards de Illustrator), `Pathfinder` ampliado (`trim`, `minusBack`, `crop`, `outline`), cuadrículas de columnas/filas e importación de paletas (`.gpl`, `.json`, `.hex`). Los documentos borrados pasan a **Papelera** con opción de restaurar o vaciar.
- **Menú de clic derecho, máscaras, cuchillo y Shape Builder:** clic derecho sobre objetos para ordenar, aplicar booleanas, recortar con máscaras (incluyendo máscara inversa), copiar/pegar propiedades y guardar en Assets; cuchillo (`Shift+K`), Shape Builder (`Shift+M`), plantillas y paletas en Library con miniaturas reales y 36 comandos nuevos para el agente.
- **Blindaje multipágina y contratos:** exportación e importación multipágina fiel (SVG, PNG, JPG, WebP), efectos FX y soft-proof sin recortes en lienzo infinito, protección de objetos y guías bloqueadas y estabilidad al salir durante trazos o edición de texto.

### Escala vectorial, guardado fuera del hilo y limpieza KISS (2026-12-10 a 2026-12-12) · [086](docs/history/086-2026-12-W50-kiss-cleanup.md), [087](docs/history/087-2026-12-W50-escala-vectorial-render.md), [088](docs/history/088-2026-12-W50-guardado-fuera-del-hilo.md)
- **Rendimiento con miles de vectores:** caché `Path2D` de escena, repintado solo de zonas modificadas, *culling* y miniaturas en bloques cortos para mover escenas grandes sin tirones.
- **Guardado al soltar sin bloquear la interfaz:** los commits grandes en formato 2 (`store-v2`) se arman en un *Web Worker* (bajando el bloqueo en el hilo principal de ~330 ms a ~12 ms en escenas de 10.000 trazados) reutilizando el texto de objetos sin cambios.
- **Limpieza interna KISS:** reducción de archivos sobredimensionados, eliminación de código/CSS muerto y 29 nuevos tests adversariales.

## v0.5.0 — Diciembre 2026

### Auditoría Core + Visual: PDF/X-4 real, ZIP en `store-v2`, tokens y breakpoints (2026-12-10) · [085](docs/history/085-2026-12-W50-audit-fixes-pdfx4-zip-tokens.md)
- **PDF/X-4 completo:** las formas `path` (curvas, `evenodd`, escala `box0` y rotación) salen como vectores PDF reales y las capas `fx` (`layer` y `below`) se rasterizan al DPI objetivo respetando sangrado y preservando capas vectoriales/K-only superiores, con reporte en `preflight`.
- **Exportación ZIP en formato 2:** *Settings → Download all as ZIP* lee ahora el estado vivo de `store-v2/` bajo bloqueo y sin claves API, en lugar del `state.json` congelado.
- **Temas, responsive y límites:** `Original` restaurado al 100% (`theme-tokens` en verde), tokens CSS rotos corregidos, sombras de barras ajustadas en temas claros/contrastes, breakpoints unificados a `767 px`, `MAX_SIDE = 8192` alineado entre motor/comandos/`ExportOptions` y documentación sincronizada.

### Reorganización GUI, Mobile-First → Tablet → Desktop y nivelado visual (2026-12-09) · [084](docs/history/084-2026-12-W50-gui-reorg-responsive-nivelado.md)
- **Navegación e inspector modular:** barra lateral reorganizada (`Home`, `Explore`, `Designs`, `Brand Library`, `Spaces`, `Sessions`), inspector de Designer con 6 módulos esenciales (`Navigator`, `Layers`, `Adjust`, `Fx`, `AI Tools`, `Uploads`) + `+` para módulos opcionales, rail etiquetado (`3.5rem`) y menú contextual en el lienzo.
- **Responsive y nivelado *theme-agnostic*:** transición limpia Móvil (`375 px`) → Tablet (`768–1099 px`, `> 85 %` lienzo libre) → Escritorio (*edge-to-edge*) y token derivado `--accent-ui` para controles menos estridentes en las 5 bases y 6 acentos.

### Ola 0: guardado `store-v2` delta, limpieza de archivos temporales CLI y endurecimiento (2026-12-08) · [083](docs/history/083-2026-12-W50-ola0-persistencia-cli.md)
- **Guardado sin falsos `Save error`:** carpetas en formato 1 (`state.json`) o formato 2 (`store-v2/HEAD.json`) aceptan los guardados incrementales (`delta`) con recuperación idempotente tras cortes de red (`commitId`/`retryOf`), ventana deslizante de gasto y protección contra pérdidas durante la migración.
- **CLI externo limpio:** los envíos y artefactos rechazados o interrumpidos cierran sus descriptores y borran siempre sus archivos `.tmp.*` sin dejar residuos ni promesas colgadas.
- **Designer:** `Auto-Develop` protege ediciones concurrentes y Undo; `Canvas size` limpia el borrador de fondo y recalcula la proporción al cambiar de documento.

### UX-F1 cierre: Bloques A/B, pulido de superficies y móvil `375 px` (2026-12-07) · [082](docs/history/082-2026-12-W49-ux-f1-bloques-ab-packs-movil.md)
- **Controles de documento y guías:** `Fit width`/`ZoomPill` con cámara estable, confirmación inline en `Trim to content`, `Document ▾` con `Import`, `[☰•]` agrupado y `Guides & rulers` en 3 puntos.
- **Rendimiento y móvil:** `Navigator` con throttle de `100 ms`, bus de inspector unificado y diseño móvil `375 px` ajustado sin desbordamiento horizontal.

### UX-F1: contextualización, Photo Develop universal, Bézier, móvil/tablet y audio/vídeo (2026-12-06, `task/ux-f1`) · [081](docs/history/081-2026-12-W49-ux-f1.md)
- **Tira contextual e inteligencia directa:** barra flotante sobre el objeto seleccionado (`Develop`, `Crop`, `Remove BG`, `Remove object` en raster; propiedades vectoriales/texto y alineación multi-selección) y TopBar conservada limpia bajo ADR 0024 sin modos cosméticos.
- **Photo Develop universal y recorte unificado:** cualquier imagen soporta revelado no destructivo (`OGSR` en `blobDb`, 16/32-bit, `Auto-Develop` `$0`, `Before / After (\)` incluso con capa bloqueada) arriba del todo en `Properties`, y un único `Live crop (C)` en `Transform & Page` + tira contextual con proporciones y soporte rotado/espejado.
- **Vector y documentos:** Pluma Bézier punto a punto (`P`), `Edit (V)` inicial, `New document…` en `px`/`mm`/`in` con perfiles separados y destino `Fill · Stroke · Brush` en `Color`.
- **Móvil, tablet y medios:** `Sidebar` oculta en móvil, `MobileBottomSheet` en 1 fila (`50px`), `ThumbQuickRail` Zurdo/Diestro, gestos táctiles, pestañas `Chat | Board` en Studio (`≤768 px`), `VideoDirectorBar`, modo `Audio` unificado y recorte local WAV (`$0`).

### Panel modular, cámara y Conversation en el Designer (2026-12-01) · [080](docs/history/080-2026-12-W49-panel-modular-designer.md)
- **Inspector modular:** el panel lateral del Designer ahora son módulos (capas, propiedades, navegador…) que puedes reordenar, colapsar, redimensionar con ratón o teclado, acoplar a la izquierda o a la derecha (riel interno o externo) o dejar flotando.
- **Cámara unificada:** `Navigator` (vista previa, zoom, rotación y espejo), `ZoomPill` (esquina, barra superior u oculta) y la herramienta `Zoom (Z)`. Ajustar a vista y a ancho funcionan también con el lienzo rotado o en espejo, y las reglas y guías avisan cuando la cámara está transformada.
- **Conversation** separada de **Create**: flotante o acoplada a todo el alto, sin mover la barra de herramientas, con tira de adjuntos.
- **Effects (FX)** integrado en el inspector.
- Auditoría de UX/UI y pruebas a ciegas de usuario nuevo antes de integrar ([informe](docs/audits/designer-ui-ux-2026-12-01/informe.md)).

## Noviembre 2026

### Barra superior minimalista (2026-11-29)
- Barra plana y compacta: sesión y `Document ▾`, deshacer y rehacer, `Save` con indicador de estado y reintento; Centro de Control `☰` a la derecha. `Settings` pasa al fondo de la barra lateral.

### CLI externo `ogs`, piloto en sandbox (2026-11-28) · [079](docs/history/079-2026-11-W48-cli-externo-sandbox.md)
- Nuevo comando `ogs` (`--help`, `find`, `run`, `status`) para que un agente externo use los mismos comandos que el agente interno ([ADR 0030](docs/decisions/0030-nucleo-de-comandos.md)).
- Incluye `ogs fetch` (recoger un export) y `ogs upload` (subir un archivo temporal, hasta 256 MiB).
- **Por ahora solo en `npm run dev:sandbox`**, ligado a `127.0.0.1:5183` y a una pestaña que tú vinculas. Token efímero con permisos `0600` y aprobación contextual (Approve / Reject) para escribir, gastar o borrar.

### Color profesional (2026-11-28)
Revela archivos DNG en Designer, ajusta colores en RGB, Lab o CMYK y comprueba qué tonos quedan fuera del perfil de impresión. Exporta en PNG o TIFF de 16 bits, o prepara un PDF/X‑4 con comprobación previa. También puedes importar EXR y exportar EXR o AVIF.

### Marca sincronizada en vivo (2026-11-27) · [078](docs/history/078-2026-11-W48-brand-sync-y-pulido.md)
- Logos y componentes de marca enlazados: al cambiar el original se actualizan sus instancias, o lo haces tú con **Update now**, **On demand** o **Revert**.
- Tokens de radio y de grosor de trazo.
- Incorporación estilo Canva: arrastras tus archivos una vez y **Link all** los enlaza en un clic.
- Exportación SVG con enlace a `vigente/<nombre>.png` para abrirla en Inkscape.
- Guía: [marca y tokens](docs/guia-marca-y-tokens.md).

### Kits de marca en Library (2026-11-24) · [077](docs/history/077-2026-11-W48-kits-marca.md)
- Design systems, brand kits y moodboards en Library, con versiones inmutables, tokens, componentes, fuentes propias y categorías. El agente también puede usarlos.
- Library, recursos y generaciones quedan protegidos contra guardados que pierdan datos.
- Grupos vacíos y anidados en Nodes y en Library, con confirmación al borrar.

### Dinero más estricto (2026-11-21 a 2026-11-23) · [074](docs/history/074-2026-11-W47-master-listas-dinero.md), [075](docs/history/075-2026-11-W47-master-dinero-checks.md), [076](docs/history/076-2026-11-W47-master-dinero-dplus.md), [072](docs/history/072-2026-11-W47-master-arrastre-envios.md)
- **Un solo veredicto de presupuesto.** «Continue once» vale solo para esa acción; al pasar el tope el resumen vuelve a preguntar.
- **Sin precio nunca es 0 \$:** se muestra «≥\$X» o «Price unknown», y un reintento más caro de lo aprobado se detiene.
- **Registro durable de envíos:** antes de cada petición facturable se guarda el intento. Si no se pudo guardar, no se envía y la app dice «Nothing was charged» con opción de reintentar.
- Las generaciones locales o gratuitas interrumpidas por una recarga se ven y se pueden relanzar con **Retry** gratis.

### Nodes más rápido y más sólido (2026-11-18 a 2026-11-22) · [068](docs/history/068-2026-11-W47-master-nucleo-nodos.md), [069](docs/history/069-2026-11-W47-master-cierre-fusion.md), [070](docs/history/070-2026-11-W47-master-workers-integracion.md), [071](docs/history/071-2026-11-W47-master-solid.md), [072](docs/history/072-2026-11-W47-master-arrastre-envios.md), [073](docs/history/073-2026-11-W47-master-posicion-vista-subnet.md)
- Nuevo núcleo de nodos ([ADR 0031](docs/decisions/0031-nucleo-de-nodos.md)): una sola vía de cableado y listas cerradas de tipos, puertos y medios.
- Varios agentes en paralelo, con un hilo por agente.
- Arrastre con 200 nodos: de unos 43 a unos 52 fps, y un solo paso de deshacer por gesto.
- La posición y la vista de cada espacio se conservan al recargar.
- Guía para quien añade piezas: [cómo se añade](docs/como-se-anade.md).

### Visor, historial de versiones y persistencia en SQLite (2026-11-15/16) · [065](docs/history/065-2026-11-W46-persistencia-sqlite.md), [066](docs/history/066-2026-11-W47-visor-historial-fusion.md), [067](docs/history/067-2026-11-W47-master-estabilizacion.md)
- Persistencia en SQLite junto a los datos flexibles (`store-v2`), para que la biblioteca no pierda nada.
- Visor con **Revertir** y **Aplicar al original**, y barra con nombres habituales (Pintar, Editar, Variaciones, Convertir, Mejorar).
- Vista previa de exportación más rápida (de ~1015 ms a 3-8 ms).
- Una referencia que falta queda marcada como inválida en vez de sustituirse por la activa.
- Corregido el aviso «Disk copy… Failed to fetch» al recargar.

### Agente más ágil (2026-11-14) · [064](docs/history/064-2026-11-W46-menos-llamadas.md)
- `run_commands` agrupa pasos y evita rondas extra de descubrimiento: menos llamadas al modelo y menos espera.

### Claves en el llavero del sistema (2026-11-13) · [063](docs/history/063-2026-11-W46-claves.md)
- **Las claves ya no están en texto plano en `data/state.json`.** Viven en el llavero del sistema (`secret-tool`); la página solo guarda un marcador (`ogs:****1234`).
- Las llamadas a proveedores pasan por un proxy local con lista cerrada de hosts, que añade la clave en el servidor.
- Sin llavero, las claves van a `data/keys.json` (permisos 600) y Settings → Providers lo avisa.
- Al arrancar, una migración única mueve las claves antiguas y deja copias `*.bak-keys-<fecha>`. **Bórralas a mano cuando verifiques que todo funciona:** conservan las claves viejas en texto plano.
- Detalle en [docs/seguridad.md](docs/seguridad.md).

### Objetos, grupos, SVG y PDF (2026-11-12) · [060](docs/history/060-2026-11-W46.md), [061](docs/history/061-2026-11-W46-cierre.md)
- Selección por objeto (`Ctrl+Alt+clic` elige lo de debajo, doble clic entra en un grupo), `Ctrl+G` con subgrupos y orden de apilado con teclado.
- SVG de ida y vuelta con Inkscape, Illustrator, Figma y Canva ([intercambio SVG](docs/intercambio-svg.md)).
- PDF fiel con transparencias, mezclas y máscaras.

### Pincel y lápiz (2026-11-01) · [057](docs/history/057-2026-11-W44.md), [058](docs/history/058-2026-11-W45.md)
- Modo **Dabs** (espaciado, dispersión, variación de tamaño y ángulo, flujo), ocho presets de lápiz, bordes vivos (Tooth, Graphite, Edge) y calibración del grafito por dureza de mina.
- Borrador raster que ya no desplaza el contorno de la capa.

## Octubre 2026

- **Designer** al estilo Inkscape: formas con esquinas, trazo y nodos, alineación, selección por modo, Niveles y Curvas, pincel con presión simulada y toolbox único ([018](docs/history/018-2026-10-W40.md), [024](docs/history/024-2026-10-W41.md) a [036](docs/history/036-2026-10-W42.md), [052](docs/history/052-2026-10-W43.md)).
- **Agente:** modos Auto, Guided y Direct, tarjeta de ajustes, borrador primero, disparo forzado y precios honestos del plan ([020](docs/history/020-2026-10-W41.md), [038](docs/history/038-2026-10-W42.md), [050](docs/history/050-2026-10-W43.md)).
- **Espacios:** Chat, Node y Designer separados dentro de cada sesión, y nuevo Home ([039](docs/history/039-2026-10-W42.md), [045](docs/history/045-2026-10-W42.md), [046](docs/history/046-2026-10-W43.md)).
- **Protección de tus datos:** guarda contra pérdidas, copias automáticas y rechazo de guardados que borrarían tus sesiones ([043](docs/history/043-2026-10-W42.md)).
- **Realismo y estilos de captura**, y referencias de personajes y productos ([040](docs/history/040-2026-10-W42.md)).

El detalle completo, entradas 001 a 056, está en [docs/history/](docs/history/README.md).
