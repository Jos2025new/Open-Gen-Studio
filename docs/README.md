# Documentación de Open Gen Studio

## Dónde mirar

- [Subida binaria desde la CLI](external-cli-uploads.md): importar archivos RAW y EXR desde otro harness.

- [Reglas de trabajo](../AGENTS.md) y [método con agentes](metodo-trabajo.md): carriles rápido, estructura y delicado; checks en prueba.
- [Cómo se añade cada cosa](como-se-anade.md): comando, tipo de nodo, puerto, cableado, panel, envío de pago; cada regla con su comprobación.
- [Seguridad local](seguridad.md): riesgos reales y los descartados con prueba. Consúltala antes de avisar de un riesgo.
- [Pendientes: índice priorizado](pendientes.md): lo más crítico ahora y la lista abierta por área, con prioridad y fecha de origen.
- [Pendientes del agente, proveedores y coste](pendientes-agente.md): detalle de las filas A y B.
- [Pendientes de datos, calidad, funciones y decisiones](pendientes-sistema.md): detalle de las filas C, F y G.
- [Pendientes del Designer, formas, brocha y render](pendientes-designer.md): detalle de las filas D.
- [Color profesional y operación externa](../odd/tasks/professional-color.md): plan completo y carta RGB reproducible.
- [Pendientes cerrados](pendientes-cerrados.md): lo hecho, superado u obsoleto, con su evidencia.
- [Pendientes de la interfaz por espacios](pendientes-gui.md): Home, Create, Tools y Studio con tablero (`task/gui-cohesion`): qué queda, por qué y dónde.
- [Cómo probar la interfaz por espacios](gui-cohesion-pruebas.md): lista para el sandbox, con qué cuesta dinero y qué es gratis.
- [Capas FX: pruebas pendientes](fx-pruebas.md): validación visual, interfaz, exportación, agente y escala de ADR 0011.
- [Rendimiento raster y deshacer](raster-pruebas.md): medidas antes/después, exactitud de píxeles y límites.
- [Depurar y medir](depuracion.md): registro de rendimiento (Ctrl+Alt+P), marcadores, informe, sondas y pruebas de una sola pieza.
- [Problemas conocidos del 2026-10-18](problemas-conocidos-2026-10-18.md): 3D que falla al descargar, pérdida sin aviso tras parar el servidor, conflicto de guardado, auditoría y pendientes antiguos revisados.
- [Fusión de task/agent-forcing](fusion-agent-forcing.md): comparación con modelo-general y decisiones que no deben revertirse.
- [Catálogo de voz y efectos](catalogo-voz-y-efectos.md): modelos de texto a voz y efectos de Atlas y NanoGPT, precios por 1000 caracteres y propuesta (2026-10-08).
- [Objetos y Z](propuesta-objetos-y-profundidad.md) (2026-11-09, propuesta).
- [Imagen y texto como objetos: dos arquitecturas](propuesta-imagen-texto-como-objetos.md) (2026-11-10, solo diseño).
- [Diagnóstico del modelo de objetos](diagnostico-modelo-objetos.md) (2026-11-10): rendimiento con grupos e ida y vuelta de SVG, medido.
- [Base para PSD, AI, EPS y CorelDRAW](propuesta-formatos-externos.md) (2026-11-10, solo diseño): comparación de modelos y dos ajustes mínimos.
- [Propuesta: todo es un nodo, todo es un comando](propuesta-todo-es-un-nodo.md) (2026-11-12, sin implementar): contrato de comando, nodo, enlace y paquete; referencias contrastadas y orden de trabajo en siete pasadas.
- [Plan único de «todo es un nodo»](propuesta-todo-es-un-nodo-plan.md) (2026-11-14): la única referencia del frente; cuatro olas, estado por paso y lo que la revisión del 12-11 había quitado, recuperado.
- [Persistencia en SQLite con envío de cambios](propuesta-persistencia-sqlite.md) (2026-11-15, fases 1–4 implementadas en carpetas nuevas; pendiente migrar `data/` existente): por qué, diseño B+A medido en cuatro rondas, coste, archivos protegidos y fases.
- [Propuesta: el agente, el chat y los espacios como nodos](propuesta-nodo-agente.md) (2026-11-14, lista para aprobar): reconciliación de «todo es un nodo», acople de modelos/proveedores, metadatos de chat, Spaces en el omnilienzo, ejecución acotada con traza y comparación medida de dos arquitecturas.
- [Contratos de puertos de Nodes](propuesta-contratos-puertos.md) (2026-11-17): efecto y prueba de cada puerto data/ref/control, integridad de referencias y errores ajenos que evitamos.
- [Diagnóstico: cada pieza de cada espacio como nodo](diagnostico-piezas-nodos.md) (2026-11-17, lectura de código sin ejecutar): qué es nodo, qué es espejo y qué falta.
- [Diagnóstico: por qué el dinero abre un frente nuevo con cada arreglo](diagnostico-dinero.md) (2026-11-22, lectura de código e historial, sin proveedor): tres causas raíz, decisiones fijadas y tres arquitecturas a medir (una con el registro en SQLite en el proxy).
- [Propuesta: puerta externa de comandos](propuesta-puerta-externa.md) (2026-11-14, sin implementar): seguridad para CLI externo y MCP.
- [Propuesta: conocimiento del agente en archivos y vistas guardadas](propuesta-conocimiento-y-vistas.md): vistas de filtros, reglas del agente en `.md` al estilo OKF y carga por partes (2026-10-27, sin implementar).
- [Edición de formas](plan-edicion-formas.md): un clic transforma, doble clic edita; qué pidió el usuario, qué se aceptó y con qué fuentes.
- [Propiedades de documentos/páginas, Outline y controles contextuales](plan-doc-pages-props-outline.md) (2026-12-25): diagnóstico y plan para renombrado/controles en embebido, metadatos de documento, roles de página, Outline jerárquico y marcadores PDF.
- [Importar SVG](inkscape-importacion.md): qué queda editable (capas, grupos, formas, opacidades, blur) y qué se rasteriza, y cómo se sanea.
- [Intercambio SVG](intercambio-svg.md): contrato de ida y vuelta, otros programas, efectos y sus equivalentes; test `svg-round-trip`, `svg-import-apps`.
- [Formas al estilo de Inkscape](inkscape-formas.md): fórmulas de esquinas, trazo y desenfoque, con la línea exacta del código de Inkscape y las diferencias deliberadas.
- [Investigación: ajuste (snapping) de Inkscape frente a OGS](investigacion-snapping.md): fórmulas con cita, comparación vigente, límites comprobados y pruebas locales.
- [Diagnóstico: trazos de lineart que se deforman al encoger](diagnostico-escala-lineart.md): hipótesis, experimentos, causa (taper sin escalar y umbrales de perfect-freehand) y arreglo propuesto.
- [Investigación sK1 (GPL, solo lectura)](investigacion-sk1.md): primitivas, booleanas, degradados, tipos de nodo, color y PDF de sK1 como referencia, con licencia y lo descartado.
- [Mapa del código](map.md): contratos entre lugares que deben decir lo mismo, módulos centrales y cobertura directa. Generado; léelo antes de cambiar código.
- [Contratos del código, parte 1](map-contracts.md), [parte 2](map-contracts-2.md) y [parte 3](map-contracts-3.md): tablas completas de lugares y tests, generadas y comprobadas junto al mapa.
- Cada ficha de feature enlaza comportamiento, código y test; «sin test» marca falta de cobertura directa.
- Los ADRs conservan contexto, decisión y consecuencias.
- El historial conserva el texto original y su orden; los prefijos numéricos gobiernan la concatenación. Sus referencias históricas no prueban el estado actual.

## Features

- [Continuidad y dirección de video](video-quality.md): cobertura de fuentes, estilo por shot, cámara, física y límites de la evidencia.

- [agente: variantes automáticas por entradas y ajustes confirmados](features/agente.md).
- [agente: Auto, una tarjeta (ajustes dentro del plan, prompt adaptado al modelo)](features/agente-auto-tarjeta.md).
- [agente: cambio de modelo (delicado)](features/agente-cambio-modelo.md).
- [biblioteca](features/biblioteca.md).
- [biblioteca: kits de marca, sistemas de diseño, moodboards, tokens y fuentes](features/biblioteca-kits.md) · [guía práctica y tutorial](guia-marca-y-tokens.md).
- [estilos visuales: pestaña Style en Studio, Library y combinación con prioridad de personaje](features/estilos-visuales.md).
- [canvas](features/canvas.md).
- [apariencia: bases, resaltados y su selector en Ajustes](features/apariencia.md).
- [home y barra lateral: vista Home (hero, Apps, Tools, barra superior), secciones Spaces/Create/Tools](features/home.md).
- [Create Media y Tools: Space Panel + Space Board (ajustes a la izquierda, resultados a la derecha)](features/create-space.md).
- [Studio: chat y tablero Generations, Nodes y Designer (pasos 1 a 3)](features/studio.md).
- [designer: resize, selección raster/vectorial, cursores, importación múltiple y referencias en el dock](features/designer.md) · [UX-F1 (contextual, Photo Develop, Bézier y móvil)](features/designer-ux-f1.md) · [menús, recorte, cuchillo, páginas, plantillas y paletas](features/designer-menus.md).
- [Auditoría de UI y UX de Designer, 2026-12-01](audits/designer-ui-ux-2026-12-01/informe.md) · [Índice de auditorías y evidencia](audits/README.md).
- [Rediseño transversal UX-Next: Diseño, Foto, Video, Audio y ergonomía multidispositivo](ux-next/README.md).
- [selección y marquee de Edit por modo](features/designer-selection.md).
- Toolbox del Designer (un solo dock: familias → variantes → tarjeta de ajustes; Edit sigue la selección): código `src/components/designer/ToolDock.tsx`, `toolboxModel.ts`, `EditCard.tsx`; test `tests/toolbox-dock.test.ts`, `tests/toolbox-model.test.ts`; contrato `designer-toolbox-dock`; ver [propuesta](propuesta-toolbox-dock.md) y [plan](plan-toolbox-dock.md).
- Toolbox y pestañas (2026-11-01): tecla en tooltip, franja con selección, Properties al elegir: código `ToolDock.tsx`, `usePropsOnPick.ts`; test `tests/tool-dock-strip-and-keys.test.ts`, `tests/designer-props-on-pick.test.ts`; ver [toolbox-dock](designer-controles/toolbox-dock.md).
- Edición de nodos y selección Node·Segment·Face (2026-11-01): código `selectMode.ts`; test `tests/select-mode.test.ts`; sin prueba visual; ver [nodos-modos](designer-controles/nodos-modos.md).
- Comandos del Designer y del agente (ampliado 2026-12-29): `161` comandos `designer.*` (incluyendo `12` `designer.pdf.*`, páginas, texto enriquecido/justificación, FX y exportación), `find_commands` y `run_commands`: código `src/engine/commands/`, `src/engine/design/commands.ts`, `develop.commands.ts`, `layer.commands.ts`, `src/engine/pdf/pdf.commands.ts`, `src/engine/agent/commandCalls.ts`; tests `tests/commands-core.test.ts`, `tests/designer-commands.test.ts`, `tests/pdf-studio.test.ts`; ver [ADR 0030](decisions/0030-nucleo-de-comandos.md).
- [0031 — Núcleo de nodos: el estado vive en el nodo, un resolvedor, acciones explícitas (aceptado 2026-11-18 para la rama experimental `task/nucleo-nodos`)](decisions/0031-nucleo-de-nodos.md); diagnóstico y revisiones en [nucleo-nodos](nucleo-nodos/README.md).
- Comandos de Nodes, sesiones, biblioteca, catálogo, studio, projects, documents, MCP y skills (actualizado 2026-12-29): `37` `nodes.*`, `26` `library.*`, `24` `studio.*` (incl. `studio.audio.trim_wav`), `9` `projects.*`, `8` `skills.*`, `7` `mcp.*`, `7` `models.*`, `7` `sessions.*`, `4` `documents.*` y `2` `appearance.*` (**`292` comandos totales** con `designer.*`): código `src/engine/flow/commands.ts`, `src/engine/nodecore/commands.ts`, `src/engine/nodes/commands.ts`, `src/store/commands.ts`, `src/store/projects.commands.ts`, `src/store/documents.commands.ts`, `src/engine/mcp/commands.ts`, `src/engine/library.commands.ts`, `catalog.commands.ts`, `actions.commands.ts`, `audioTrim.commands.ts`, `skills/commands.ts`; tests `tests/*-commands.test.ts`, `scripts/check-commands.mjs` y `tests/commands-smoke.test.ts`; ver [ADR 0030](decisions/0030-nucleo-de-comandos.md) y [ADR 0032](decisions/0032-arquitectura-mcp-2026-07-28.md).
- Paleta de comandos (2026-11-14): Ctrl+K o Cmd+K abre un panel con los comandos de argumentos planos del registro (`offered()` en `commandPaletteModel.ts`). Código `src/components/shell/CommandPalette.tsx`, `commandPaletteModel.ts`; test `tests/command-palette.test.ts`; ver [ADR 0030](decisions/0030-nucleo-de-comandos.md).
- [Booleanas, Shape Builder y Fix overlaps](designer-controles/booleanas.md) (2026-11-01): test `tests/fix-overlaps.test.ts`; sin prueba visual.
- [Pincel: lápiz, Tooth, Edge y dabs](designer-controles/pincel.md) (2026-11-01): código `brushDabs.ts`, `brushEngine.ts`, `brushPresets.ts`; test `tests/brush-dabs.test.ts`, `tests/brush-living-edge.test.ts`, `tests/brush-presets.test.ts`; falta calibrar.
- [cuota provisional de trazos raster](raster-limit.md).
- [nodes](features/nodes.md).
- [persistencia](features/persistencia.md).
- [proveedores](features/proveedores.md).
- [captura: estilos de captura (CTLT), borrador primero y estilos propios](features/captura.md).
- [precio autorizado: decisiones, avisos y coste informado](features/precio-autorizado.md).
- [tarjetas del chat: ajustes, plan y variaciones (C5 a C7b)](features/chat-cards.md).
- [guarda de esquema derivado: nada pagado se envía sin esquema real](features/guarda-esquema.md).

## Decisiones

- [0001 — Proteger los datos tras el incidente del 2026-10-03](decisions/0001-proteger-datos.md).
- [0002 — No usar confirm() nativo](decisions/0002-confirmaciones-de-la-app.md).
- [0003 — Probar la app solo en el sandbox](decisions/0003-pruebas-en-sandbox.md).
- [0004 — Aprobar un coste máximo antes de usar proveedores de pago](decisions/0004-coste-maximo.md).
- [0005 — Contrato operativo del agente: implementación transversal y límites](decisions/0005-contrato-operativo-agente.md).
- [0006 — Modelo general generativo: automatización por coste e intentos enlazados](decisions/0006-modelo-general-generativo.md).
- [0007 — Modos del agente y encaje de parámetros de las operaciones](decisions/0007-modos-y-encaje-del-agente.md).
- [0008 — Límite de 30 KB en el código: los archivos que ya lo superan no crecen](decisions/0008-limite-de-tamano-en-codigo.md).
- [0009 — Puerta de disparo por operación, comportamiento de los modos y enmiendas a 0007](decisions/0009-disparo-forzado.md).
- [0010 — Estrategia de pruebas: tests fiables con carga y cobertura por riesgo](decisions/0010-estrategia-de-pruebas.md).
- [0011 — Capas de filtros y efectos no destructivos (FX)](decisions/0011-capas-fx.md).
- [0012 — Registro de rendimiento para sesiones de prueba](decisions/0012-registro-de-rendimiento.md).
- [0013 — Un solo tipo de campo para los ajustes, y la brocha de PaintTool SAI (propuesto)](decisions/0013-campos-y-brocha.md).
- [0014 — Guardar cada sesión por separado (aceptado 2026-10-12; implementación parcial 2026-10-13)](decisions/0014-sesiones-separadas.md).
- [0015 — Píxeles en mosaicos de 256² con copia al escribir (propuesto; el historial en mosaicos de 64² ya está en memoria, sin guardado por mosaicos)](decisions/0015-mosaicos-de-pixeles.md).
- [0016 — Modo Dibujo y modo Diseño (aceptado 2026-10-13; pendiente la regla de capas con trazos editables)](decisions/0016-dibujo-y-diseno.md).
- [0017 — Espacios: Space Panel + Space Board, y Studio con tablero (aceptado 2026-10-15; rama sin fusionar)](decisions/0017-espacios-panel-y-tablero.md).
- [0018 — Canvas efectivo del agente y la herramienta open_board (aceptado 2026-10-15; rama sin fusionar)](decisions/0018-canvas-efectivo-del-agente.md).
- [0019 — Tipografía: DM Sans y Outfit en la app, Inter en el Designer (aceptado 2026-10-17)](decisions/0019-tipografia-app-y-designer.md).
- [0020 — Estructura de Home: hero, Apps, Tools y For deeper work (aceptado 2026-10-17)](decisions/0020-estructura-de-home.md).
- [0021 — Nunca enviar una petición de pago con esquema derivado (aceptado 2026-10-18)](decisions/0021-esquema-derivado-sin-envio.md).
- [0022 — Guardado local-first sin bloqueo: una pestaña activa, guarda por contenido y avisos persistentes (aceptado 2026-10-18; fase 1 en `task/save-guard`)](decisions/0022-guardado-local-first-sin-bloqueo.md).
- [0023 — Spaces separados de los Workspaces (etapa 1)](decisions/0023-spaces-separados-etapa-1.md).
- [0024 — Identidad visual: sistema de tarjetas, bases y resaltado (aceptado 2026-10-20; pasos 1 y 2 en `task/workflow-ask-first`)](decisions/0024-identidad-visual-tarjetas-bases-resaltado.md).
- [0025 — Revisión de la sesión «house party»: número confirmado, revisiones del plan, crédito, cambio de modelo o proveedor y aspecto por entregable (aceptado 2026-10-20)](decisions/0025-revision-sesion-house-party.md).
- [0026 — Motor de booleanas: Clipper2 (BSL-1.0) y ajuste de curvas (aceptado 2026-11-01; actualizado el mismo día)](decisions/0026-motor-booleano.md).
- [0027 — Pincel: cápsula, dabs (aceptado 2026-11-01)](decisions/0027-motor-pincel-dabs.md).
- [0028 — Grafito (propuesto)](decisions/0028-lapiz-grafito.md).
- [0029 — Recorredor de interfaz: la máquina busca a lo ancho, solo lo confirmado se fija (enfoque aceptado 2026-11-07; sin implementar)](decisions/0029-recorredor-de-interfaz.md).
- [0030 — Núcleo de comandos: un registro, dos entradas, un paso de deshacer por historial (aceptado 2026-11-13; núcleo, Designer, agente, Nodes y sesiones en `task/commands`)](decisions/0030-nucleo-de-comandos.md).
- [0032 — Arquitectura MCP alineada a `2026-07-28`, seguridad por llamada y ruta OAuth 2.1 (aceptado 2026-12-27; `task/agent-mcp-install`)](decisions/0032-arquitectura-mcp-2026-07-28.md).

## Propuestas de interfaz

- [La interfaz del Designer según la filosofía de ibisPaint, Photoshop, Feather 3D y SketchUp](propuesta-gui-pintura.md) (2026-10-10), sin implementar.

- [Plan: interfaz del Designer como mesa de trabajo de diseño](plan-designer-ux.md) (2026-10-10), en curso en `task/designer-ux`.
- [Plan: Designer fluido](plan-fluidez.md) (2026-10-12): objetivo, umbrales, etapas y autorizaciones; las revisiones lo enmiendan, no lo reabren.
- [Arquitectura del guardado protegido](arquitectura-guardado.md) (2026-10-18, fase 1): piezas, flujos (guardado, rechazo, arranque, pestañas), qué se guarda dónde, qué tocar cuando la app crece y diagnóstico.
- [Persistencia protegida](persistencia-protegida.md) (2026-10-18): archivos y tests protegidos por la regla 5 de AGENTS.md, revisiones y evidencia por tipo de cambio; lo comprueba `scripts/check-protected.mjs`.
- [Propuesta: persistencia protegida](propuesta-zonas-protegidas.md) (2026-10-18), implementada: documento, regla y comprobación; SQLite como dirección de la fase 2.
- [Propuesta: Spaces separados de los Workspaces, con lugar y modo en cada generación](propuesta-sesion-espacios.md) (2026-10-18), sustituida por la v5: campos place y mode, Reusar, historial de prompts y espacio recordado.
- [Propuesta v5: Spaces separados de los Workspaces](propuesta-spaces-v5.md) (2026-10-18), implementada en dos etapas (`task/space-session-1`, 2026-10-19): resultados de texto, guarda de hidratación y presupuesto de tamaño.
- [Propuesta: el agente pregunta antes de cargar un workflow](propuesta-workflow-despues-de-preguntar.md) (2026-10-19), sin implementar: ficha corta antes de preguntar, `ready: true`; plan para otro agente.
- [Propuesta: sistema visual acotado de las tarjetas del chat](propuesta-sistema-visual-tarjetas.md) (2026-10-20), sin implementar: inventario con valores fijos, tres tamaños, reglas para agentes y plan de migración.
- [Maqueta estática del sistema visual de tarjetas](mockups/tarjetas.html) (2026-10-20), con su [CSS propuesto](mockups/propuesta.css): antes y después, con las hojas reales de la app.
- [Propuesta aprobada: bases y color de resaltado](propuesta-temas.md) (2026-10-20), paso 2 (tokens, bases y selector en Ajustes) implementado en `task/workflow-ask-first`: selector Sistema/Atlas/Grafito/Claro/Original, seis resaltados con Aurora, contrastes WCAG, almacenamiento. Maqueta en [temas.html](mockups/temas.html) y [temas-2.html](mockups/temas-2.html); CSS: [Atlas](mockups/base-atlas.css), [Grafito](mockups/base-grafito.css), [Claro](mockups/base-claro.css), [Original](mockups/base-original.css), [acentos](mockups/acentos.css), [Aurora](mockups/aurora.css).
- [Propuesta: toolbox del Designer como dock con barra contextual](propuesta-toolbox-dock.md) (2026-10-23): pasada 1 implementada; las pestañas y los ajustes contextuales avanzados quedan pendientes.
- [Plan: toolbox del Designer por flujo de trabajo](plan-toolbox-dock.md) (2026-10-23): alcance, reparto y evidencia de la pasada 1.
- [Maqueta: toolbox del Designer](mockups/toolbox-dock.html) (2026-10-23): variantes arriba, ajustes en medio y 11 iconos abajo. HTML real de la app, capturado con [capture-tools.js](mockups/toolbox-dock/capture-tools.js) y [capture-dock.js](mockups/toolbox-dock/capture-dock.js) y empaquetado por [build.mjs](mockups/toolbox-dock/build.mjs) en [real-1.js](mockups/toolbox-dock/real-1.js) [real-2.js](mockups/toolbox-dock/real-2.js) [real-3.js](mockups/toolbox-dock/real-3.js) [real-4.js](mockups/toolbox-dock/real-4.js) [real-5.js](mockups/toolbox-dock/real-5.js) [real-6.js](mockups/toolbox-dock/real-6.js) [real-7.js](mockups/toolbox-dock/real-7.js) [real-8.js](mockups/toolbox-dock/real-8.js) [real-9.js](mockups/toolbox-dock/real-9.js) (generados; no editar).
- [Inventario de herramientas del Designer](inventario-herramientas-designer.md) y [parte 2](inventario-herramientas-designer-2.md) (2026-10-23): redirigidos a las notas de Controles del Designer (abajo); no añadir datos ahí.
- [Controles del Designer: matriz de estado actual](designer-controles/README.md) (2026-10-28): una nota por superficie con cada control, su archivo:línea, estado que cambia, cuándo aparece y su lugar en la reagrupación propuesta.
- [Controles de Studio](studio-controles/README.md) (2026-10-28): 248 controles por superficie, leídos del código; su índice enlaza cada nota.
- [Controles de Nodes](nodes-controles/README.md) (2026-10-28): 393 filas por superficie, leídas del código; su índice enlaza cada nota.
- [Rastreo de historia](rastreo/README.md) (2026-10-28): pendientes, decisiones revertidas, regresiones y contradicciones por área, verificados en el código.
- [Maquetas de ajustes del Designer](mockups/designer-ajustes/index.html) (2026-10-28, sin implementar): [a1-brush-orden](mockups/designer-ajustes/a1-brush-orden.html), [a2-capas-acciones](mockups/designer-ajustes/a2-capas-acciones.html), [a4-seleccion-modo](mockups/designer-ajustes/a4-seleccion-modo.html), [a5-fx-add-arriba](mockups/designer-ajustes/a5-fx-add-arriba.html), [b-iconos](mockups/designer-ajustes/b-iconos.html), [b8-dock-toggle-duplicado](mockups/designer-ajustes/b8-dock-toggle-duplicado.html), [c10-guias](mockups/designer-ajustes/c10-guias.html), [c11-alinear](mockups/designer-ajustes/c11-alinear.html), [c13-gradiente-end](mockups/designer-ajustes/c13-gradiente-end.html), [c9-brush-avanzado](mockups/designer-ajustes/c9-brush-avanzado.html), [d14-navegador](mockups/designer-ajustes/d14-navegador.html), [f-variantes](mockups/designer-ajustes/f-variantes.html), [g-swatch-dock](mockups/designer-ajustes/g-swatch-dock.html), [index](mockups/designer-ajustes/index.html).
- [Designer: documento técnico](designer-tecnico.md) y [parte 2](designer-tecnico-2.md): arquitectura, motor, persistencia, superficies, hallazgos, pendientes y pruebas, con `archivo:línea`.
- [Designer: guía de usuario](designer-guia-usuario.md) (2026-10-23): cómo usar cada herramienta, capas, selección, efectos, exportar y atajos, en español llano.
- [Arquitectura de render profesional](arquitectura-render.md) (2026-10-12; estado al 2026-10-13): cómo lo resuelven Krita, GIMP, Photopea, Figma y pixiv, qué hace OGS hoy, cambio de rumbo y estado de las 8 tareas.
- [Cifras de partida del documento profesional](render-baseline.md) (2026-10-12): gestos medidos con Canvas2D actual (tarea 1), renderer, límites y pasadas descartadas.
- [Estado del cierre de render-bench](render-estado.md) (2026-10-13): fuente única de pendientes; estado de las 6 entregas del plan, atribución de commits y contradicción abierta.
- [Investigación: cómo resuelve memoria y rendimiento PhotoCraft (Rust+wasm) y qué aplicar en OGS](investigacion-photocraft.md) (2026-10-13), solo lectura del código.
- [Investigación: memoria del Designer con 4 GB y 2 GB](investigacion-memoria.md) (2026-10-13), solo lectura: cifras por proyecto, verificación de fuentes, técnicas RAM/DISCO y cálculo por etapas.
- [Investigación: Patchy frente a OGS en render, memoria y persistencia](investigacion-patchy.md) (2026-10-13), solo lectura: comparación por tema, adopción y cinco ideas priorizadas.
- [Decisión del motor de render (Tarea 2): estado, bloqueos y cifras sin recomendación final; aplazada por decisión del usuario](decision-motor.md) (2026-10-12).
- [Pruebas de modelos y prompting](modelos-pruebas.md): casillas para el usuario (estilos, realismo, roles, operaciones, guías, precios, latencia); marca las de pago.
- [Investigación: prompting y roles de referencia](investigacion-prompting-referencias.md) (2026-10-14): roles por modelo, esquemas, guías nuevas y URLs.
- [Banco de fluidez: instrucciones al agente de pruebas](fluidez-pruebas.md): producción aislada, casos habitual/exigente y límites de las medidas.
- [Regiones retenidas del Designer](render-regions.md): dirty raster, cajas totales, FX y evidencia de paridad.

- [Timeline breve de esta sesión de Designer UX](timeline-designer-ux.md) (desde 2026-10-11).
- [Investigaciones con scripts reproducibles](investigaciones/README.md): grafito 2026-11.

## Historial

- [090 · Pages, Papelera, Lotes 7–8 y UI4–UI5](history/090-2026-12-W50-pages-trash-lote7.md) — lienzo infinito, papelera, Pathfinder extra, colores globales, booleanas vivas y cierre `task/dm-ui5`.
- [Historial por semanas e informes](history/README.md): todas las entradas de `docs/history/`, en orden.
- [087 — Escala vectorial del Designer](history/087-2026-12-W50-escala-vectorial-render.md) (2026-12-12): 10k objetos, arrastre sin congelar; bloqueo en arrastre de 59,9 s a 0,96 s en la fase 3; el guardado al soltar queda pendiente.
- [088 — Guardado al soltar fuera del hilo](history/088-2026-12-W50-guardado-fuera-del-hilo.md) (2026-12-12): envío al disco e IndexedDB en un worker y texto reutilizado por objeto; hilo principal por guardado con 10k objetos de ~400 ms a ~50-57 ms.
- [089 — Designer: menús, recorte, cuchillo, plantillas y paletas](history/089-2026-12-W50-designer-menus.md) (2026-12-13): 37 commits de `task/designer-menus`, 36 comandos nuevos; evidencia y pendientes D60-D64.


- [Encargo para un auditor externo (2026-10-28)](audits/encargo-auditor-externo.md): docs y caza de un bug, solo sandbox y sin gasto.
- [Reproducciones de sospechas (2026-10-29)](audits/repro-2026-10-29.md): 11 `it.fails` en `tests/repro-*.test.ts`; H11 descartado.
- [Auditoría externa (2026-10-29)](audits/auditoria-externa-2026-10-29.md): 11 de 39 citas no sostenían su frase; la rama compacta de formas es alcanzable; objeción sobre H3 retractada.
- [Auditoría de Guides y Sizes (2026-10-23)](audits/auditoria-toolbox-guides-sizes.md): 7 hallazgos, corregidos en 1077248.
- [Auditoría OpenRouter contra su doc oficial (2026-10-25)](audits/auditoria-openrouter.md): modelos de vídeo e imagen principales; vídeo sin `input_references` ni passthrough; nada corregido aún.
- [Verificación de Manus AI de la auditoría OpenRouter, cruzada con el código (2026-10-25)](audits/auditoria-openrouter-manus.md): 10 puntos de código comprobados; nada corregido aún.
- [Fichas oficiales de modelos (2026-10-25)](audits/fichas-oficiales-2026-10-25.json): límites por llamada de imagen y vídeo según cada fabricante, con URL y cita; base de `officialLimits.ts` y del trabajo de vídeo pendiente.
- [Investigación: sondeo de trabajos de vídeo (2026-10-25)](investigacion-sondeo-video.md): intervalos de OpenMontage, ComfyUI, fal, Replicate, Runway, Vercel AI SDK y LiteLLM; base de la decisión D4.
- [Plan: proveedores contra su doc oficial (2026-10-25)](plan-proveedores-2026-10-25.md): fases atómicas con evidencia, decisiones D1-D4 y verificación.
- [Ejecución del plan de proveedores](proveedores-ejecucion-2026-10-25.md): cambios por fase, pruebas y límites de la evidencia.
- [Autocompletado de referencias con @: investigación](investigacion-selector-referencias.md) y [maqueta histórica](mockups/referencias-arroba.html): el usuario pide solo el selector en los campos actuales, sin rediseño.
- [Auditoría NanoGPT contra su doc oficial (2026-10-25)](audits/auditoria-nanogpt.md) y [segunda pasada](audits/auditoria-nanogpt-2.md): referencias solo por enlace; último fotograma de H3 Max y Gemini Omni; nada corregido aún.

## Trazabilidad

Tabla «Registro» del antiguo `TRAZABILIDAD.md` (hoy una nota local, fuera del repositorio), dividida por tamaño. Qué hace cada cambio, dónde está, qué lo verifica y qué queda sin verificar.

- [Registro 1: T1–T6, commits de proveedores y música (4c-2)](trazabilidad/registro-1.md).
- [Registro 2: 3D, Designer, ruta del agente, gasto y C1–C4](trazabilidad/registro-2.md).

## Verificación

- [Conservación transversal](continuity-contract.md).

- [Error de referencia 3D: adjunto, captura vigente y límites](agent-3d-view-reference.md).

- [Contrato del operador](agent-operator-contract.md).

- [P0 + P1a: biblioteca, consentimiento, pruebas y límites](agent-library-consent.md).

- [Contrato operativo del agente: evidencia H01–H13, inferencias y límites](agent-contract-evidence.md).
- [Contrato operativo](agent-contract-validation.md).

- [Línea base del agente: script, resultados y límites](agent-baseline.md).
- [Comparación NanoGPT](nanogpt-price-comparison.md).
- [Prueba manual de revisión de precio: Continuar y Cancelar sin gasto](price-review-sandbox.md).
- [NanoGPT expansion-2](nanogpt-price-expansion-2.md).

`node scripts/check-docs.mjs` comprueba tamaños, índice, ADRs, enlaces de las fichas y posibles secretos. `node scripts/check-sizes.mjs` aplica el límite de 30 KB fuera de `docs/` (ADR 0008). `npm test` ejecuta primero las salvaguardas y estas dos comprobaciones. La lectura de data/ real no forma parte de estos controles.

- [Corrección: variantes compatibles tras confirmar ajustes](confirmed-input-variants.md).
