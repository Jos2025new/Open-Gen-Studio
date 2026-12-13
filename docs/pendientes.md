# Pendientes: índice priorizado

Lista única de lo que sigue abierto, ordenada por prioridad y con la **fecha de origen** (la primera vez que aparece) para que lo viejo se vea. Revisión completa del 2026-10-22 sobre `task/workflow-ask-first` (`c034614`): cada ítem se contrastó con el código, los commits o el informe de la prueba de sandbox del 2026-10-21. Lo ya resuelto está en [pendientes-cerrados](pendientes-cerrados.md), con su evidencia.

**Prioridad** (criterio del usuario): *crítico* = promesa rota (el modelo o proveedor nunca cambia solo, nunca gastar más de lo mostrado, una alerta nunca dice algo falso), entregable equivocado, fricción de uso, datos y claves. *Alto* = velocidad o interfaz que se frena con el uso, y riesgos de dinero o datos que se pueden acotar. *Medio* = probar o completar. *Bajo* = opcional o sin decidir.

**Cómo se mantiene.** Una fila por ítem, con ID estable (A1, B2…) que usan los archivos de detalle. Al cerrar uno: se quita de aquí y de su detalle y se añade a [cerrados](pendientes-cerrados.md) con commit o test. Un ítem nuevo lleva su fecha de hoy. Evidencia: **código** (leído), **test**, **sandbox** (puerto 5183), **usuario**, **informe** (prueba de GPT del 2026-10-21), **propuesta** (sin implementar).

## Núcleo de nodos, UX-F1 y Ola 0, pendientes actuales (2026-12-08)

- **Ola 0 (`HTTP 400 /x/store/v2/commit` + carreras `.tmp` CLI):** ~~pendiente~~ **Cerrada en `task/ola0` (`a0069812`)**; ver [083](history/083-2026-12-W50-ola0-persistencia-cli.md) y [pendientes-cerrados](pendientes-cerrados.md). Nota preexistente `P3` (escrituras de formato 2 con nombres fijos antes de `HEAD.json`, ADR 0014) queda superada al migrar `data/` a SQLite (punto 10 abajo).
- **Diferido a Olas 2–5 (`task/ux-f1` fusionada en `main` `bc5ae443`):** personas dedicadas `Photo`/`Video`/`Audio`, perfiles de espacio/`QuickAccess`, Curva 2D/Histograma, Timeline multipista/`-14 LUFS`, nodos `develop`/`sequence`/`audiomix`, y ampliación de `Ctrl+K`. Ver [081](history/081-2026-12-W49-ux-f1.md), [082](history/082-2026-12-W49-ux-f1-bloques-ab-packs-movil.md) y [ux-next](ux-next/README.md).
- **Cierre UX de Designer y TopBar (`main` `bc5ae443`):** Bloques A (`A1–A4`) y B (`B1–B3`), Packs 1–4, fixes GPT/`D23` y móvil `375 px` fusionados en `main`; **queda abierto B4 (`ExportPanel`)** esperando maqueta del usuario. Detalle en [10-cierre-sesion-2026-12-07](ux-next/10-cierre-sesion-2026-12-07.md) y [pendientes-gui](pendientes-gui.md).

## Núcleo de nodos, tras la fusión (2026-11-19)

El núcleo de nodos (ADR 0031) y el hilo por agente están en `main`. La sesión 2026-11-19/20 fusionó en `main` la rama menor de Grok, la fricción y los nombres de agentes, el gasto por una sola puerta, el descriptor y los avisos. La revisión SOLID de Opus (14 hallazgos) está en `main` (2026-11-20). La sesión maestra 4 (2026-11-21) fusionó el arrastre con 200 nodos y el registro durable de envíos; la 5, la posición al recargar y la vista por espacio; la 6 (2026-11-22), las listas cerradas, una vía de cableado y el núcleo del dinero; la 7, el dinero crítico y los checks de disciplina; la 8 (2026-11-22/23), los arreglos urgentes de dinero, el núcleo D+ (`f43b5352`: ticket por aprobación, puerta `paidSend` no rodeable, huella real, pase único por paso y recarga local visible con Retry gratis; absorbe y cierra **p9**) y **p10** (`e476225a`: rejilla espacial, paneles y zonas de clic). Lo pendiente tras la sesión 8 está resumido abajo y detallado en [076](history/076-2026-11-W47-master-dinero-dplus.md).

### Abierto tras los kits de Library (2026-11-25)

- **Agente con kits y un modelo real** (*pendiente de verificación*, 2026-11-24): `library.item.add`, `library.item.save`, `library.item.insert`, `library.font.list` y los tokens `{token}` solo se han probado con tests, nunca con un modelo de pago. Antes de probarlo, el usuario tiene que dar el modelo, el gasto máximo y su sí. Ficha: [biblioteca-kits](features/biblioteca-kits.md).
- **Tokens que faltan** (*medio*, 2026-11-25): espaciado, radio, peso, colores de efectos y colores que no son hex aún no se enlazan. Tampoco se ha abierto un archivo exportado en Figma o Penpot reales.
- **Piezas de kit que faltan** (*medio*, 2026-11-24): plantillas, miniaturas de componentes y «New style» a partir de referencias. Fonts no mira las versiones guardadas de un kit.

### Abierto tras la sesión maestra 8 (2026-11-23)

- **Prueba real con proveedor de pago en sandbox** (*pendiente de verificación*, 2026-11-23): no hecha en la sesión 8; requiere clave del usuario en el sandbox (`5183`) y modelo + coste máximo aprobados explícitamente (ADR 0004). Comprobar precios exacto/estimado/desconocido, límite de gasto, Cancel y «Warn after a reload during a send».
- **Decisión de colocación nodal (`nodes.node.add` y propuesta estilo Blender)** (*decisión*, 2026-11-23): decidir si `nodes.node.add` busca hueco libre o respeta posición explícita, la regla de paneles (solo seleccionada vs. todas reservan; 2 `it.fails` en `tests/adversarial-haiku-p10d.test.ts`), y si adoptar el enfoque estilo Blender (`bus/20261123-neon-blender-nodos.md`: colocar en cursor sin motor anti-solape, caché topológica `WeakMap<Graph, GraphIndex>`, culling/LOD bajo 20 %, tope en mundo para hit-zones).
- **Confirmación de gasto en reescritura automática** (*decisión*, 2026-11-23): decidir si `rewritePrompts` (`src/engine/agent/planSettings.ts`) debe pedir confirmación de gasto como un turno normal del agente.
- **Notas menores de cierre (Hydrogen) y altos/medios del ataque final de D+ (Neon)** (*alto/medio*, 2026-11-23): `scripts/check-paid-send.mjs:28-31` (`resolveTarget`) no limpia `?query`/`#hash` ni rutas absolutas `/src/...` (alto, sin fuga actual); falso `COMMAND_REVIEW_CHANGED` recuperable en lote parcial tras 402 si cambia `maxCountPerRequest` (`sendInputs.ts:212`); `OVER_LIMIT` en `lowerBound` si la cotización viva supera presupuesto restante y mínimo inicial (`paidSend.ts:68`); `bindDynamicFingerprint` sin reintento en `specialSends.ts` para `transcribe` dinámico; `[write, spend]` fallido deja `write` en `done` tras revertirlo; `approveNodeRunNow` sin guardia para `runIds` vacío; `priceFromEstimate` ignora `unbounded` con `usd === 0`; `compactApprovalTickets` puede purgar `plan:<itemId>` en planes `error`/`partial`.
- **Hallazgos menores de Haiku en sandbox (sin proveedor)** (*alto UX / medio*, 2026-11-23): chat en modo local sin LLM confuso en el primer uso (responde «Estoy en modo local (sin LLM)» y no genera nada); Local Sketch devuelve un degradado con sol y colinas sin relación con el prompt (parece roto; se suma a la falta de etiqueta «Free» y al resto de medios de Haiku heredados en [075](history/075-2026-11-W47-master-dinero-checks.md) y puntos 3–7 de 073).

## Por impacto visible (2026-11-16)

Orden acordado con el usuario por lo que más nota en diseño, usabilidad y rendimiento. Los seis marcados *nuevo* no estaban en ningún archivo.

1. ~~**Vista previa de exportación lenta**~~ **Hecho 2026-11-16**: `exportPreview` dibuja directo en un canvas pequeño y el panel lo copia tal cual; sin PNG ni decodificar dos veces. Medido en sandbox (doc 2000×1500, 40 capas, 512 px): antes ~1015 ms por vista previa (casi todo `toBlob` PNG) + 5–18 ms de muestreo; después 1.5–3 ms de dibujo + 2–5 ms de muestreo. Cifras con el navegador integrado de la app (panel posiblemente en segundo plano, que alarga `toBlob`). Diseño del panel intacto. [plan](designer-controles/plan-exportacion.md)
2. **Panel de exportación confuso** (*nuevo*, 2026-11-08): «no sé dónde cambiar el nombre». El usuario hará su propio diseño; no tocar el panel hasta que llegue y luego implementarlo fiel, con los campos compartidos y viendo cada paso.
3. ~~**Omnicanvas: el nodo del agente sale cortado por abajo al abrir**~~ **Hecho 2026-11-16**: el encuadre inicial incluye el nodo del agente. Evidencia: prueba visual en sandbox (borde inferior del agente a 814 de 850 px, antes cortado); código en `useOmniFraming.ts`.
4. ~~**Barra inferior del visor**~~ **Hecho 2026-11-16**: pestañas con icono (Pintar, Editar, Variaciones, Convertir, Mejorar). Evidencia: código y `tests/lightbox.test.ts`; prueba visual en sandbox al final.
5. **Idioma mezclado inglés/español** (*nuevo*, 2026-11-15): decisión del usuario pendiente.
6. **C0 · «Disk copy: could not save state … Failed to fetch» al recargar.** **Hecho y fusionado 2026-11-18** (zona protegida: revisión independiente adversarial de GPT 6 Luna, 23/23 tests de disco y `npm test` completo de la rama en verde, 4079 tests; fusión autorizada por el usuario) (solo el aviso al recargar; «Connected» verde con el servidor caído sigue en [detalle](pendientes-sistema.md)). Causa: el navegador aborta la escritura en vuelo al recargar y `disk.ts` lo avisaba como fallo; la copia del navegador ya está escrita y el commit queda sin confirmar y se reenvía al cargar. Ahora, tras `pagehide`, solo se calla el aborto de red (`TypeError` de fetch); una respuesta de error del servidor (p. ej. HTTP 500) siempre avisa, también en el commit v2, y `pageshow` reinicia el estado (revisión adversarial, `tests/adversarial-disk-pagehide.test.ts`). Evidencia: tests en `tests/disk-receipts.test.ts`; la causa no se pudo reproducir en el sandbox con estado vacío (sin aviso al recargar).
7. **Nodos del sistema fuera del lienzo de Nodes normal** (regla del usuario, 2026-11-17: los nodos del sistema son los que cada space genera por defecto y necesita; se ven en el omnicanvas al desacoplar o abrir un space; los nodos de Nodes también sirven en el omnicanvas; los del sistema **no** se usan en el lienzo Nodes normal). Un primer «punto 7» (`89c42d70`, `1b31f788`) hizo lo contrario y se revirtió: `ordinaryGraph` vuelve a ocultar todo nodo del sistema y «Add node» en Nodes no los ofrece; el omnicanvas sí. Hecho en código y tests (`omnicanvas*.test.ts`, `adversarial-p7-add-node.test.ts`). Falta: que cada space se abra mostrando sus nodos del sistema. [plan](propuesta-todo-es-un-nodo-plan.md)
8. **Paso 13 · puertos propios y cables entre ventanas.** Sin empezar (2026-11-17): el plan lo condiciona a un boceto aprobado (interfaz ambigua: dónde se añade un puerto, cómo se muestra «desactualizado», qué cable cruza entre ventanas), y AGENTS.md pide preguntar antes. Falta ese boceto o la decisión del usuario. [plan](propuesta-todo-es-un-nodo-plan.md)
   - **Referencias que fallan en silencio** (*nuevo*, crítico, 2026-11-17; revisión externa de GPT y lectura de Sonnet, sin ejecutar): solo se ejecutan los enlaces `data`; `ref` y `control` se dibujan y se guardan, pero nada los lee (`src/engine/flow/graph.ts:386,424`, `freshness.ts:26`). Destinos borrados o renombrados (doc, sesión, modelo) caen al activo sin aviso (`nodes/spec.ts:252,262,282,365,387`; `deleteDoc` no limpia, `design/actions.ts:92-100`). Assets que faltan se omiten con `if (a)` y se genera con menos referencias (`executor.ts:140-144,210-236`). freshness compara ids, no contenido ni revisiones. Correcciones de la segunda revisión de GPT: `ref` y `control` no tienen por qué entrar en el ejecutor, pero cada uno debe tener un efecto verificable según lo que significa (p. ej. modelo→agente cambia la configuración real); `previewRun()` ya comprueba parte de los assets antes de ejecutar; una ref puede seguir la versión vigente a propósito, así que lo que falta es distinguir «sigue la vigente» de «fijada a una revisión» y detectar cambios de contenido. Orden: (1) integridad: o el destino existe o la ref queda inválida y se ve, nunca un sustituto; (2) todo puerto declarado funciona de verdad según su tipo (decisión del usuario, 2026-11-17: no basta con marcarlo; lo que no funciona debe funcionar); (3) freshness con `assetRevisions`; (4) entradas obligatorias ausentes se rechazan antes de llamar al proveedor. Va antes del paso 13. Sin arquitectura nueva: completar contratos en `flow/`, `nodes/` y `assetRevisions.ts`. **Estado 2026-11-17 (task estabilizacion-refs):** hechos 1 (refs inválidas visibles, `deleteDoc`, siguiendo/fijada), 3 (refs declaradas obligatorias en `executor.ts`) y 4 (freshness con `ref`/`control` y revisión de assets); **2 a medias** (hecho: modelo→agente y texto de chat/agent; falta imagen de doc/library, entradas de doc/library/space, marcar nodos no idempotentes y versionar el esquema de puertos) y la integridad de modelo/proveedor inexistente; diseño y preguntas Q1–Q3 en [propuesta-contratos-puertos](propuesta-contratos-puertos.md).
   - Ideas sin prioridad (misma revisión): encapsular grafos como operador (= paso 14), dependencias por propiedad, traza o inspección de datos por nodo.
9. **Pasos 10 y 11** (dos agentes en un chat; ejecutar y parar por nodo): los hace el usuario. [plan](propuesta-todo-es-un-nodo-plan.md)
10. **Migrar datos reales a SQLite**: necesita aprobación expresa. [detalle](pendientes-sistema.md)
11. **Tests intermitentes en la suite completa**: `writer-lock-panel` y `path-boolean` (*nuevo* para este último: reabierto, figuraba cerrado en D36) fallan a veces juntos y pasan solos. 2026-11-19: ajuste de `path-boolean` en la rama `task/grok-menor`; `writer-lock-panel`: arreglada la causa (import en frío) con autorización del usuario del 2026-11-19, ver [persistencia-protegida](persistencia-protegida.md). [detalle](pendientes-sistema.md)
12. ~~**Tabla del plan con filas 8–10 duplicadas; añadir la biblioteca como paso 16.**~~ **Hecho 2026-11-17**: quedan las filas 8, 9 (motor hecho) y 10 (mensajes hechos) una sola vez; paso 16 «La biblioteca como nodo» añadido. [plan](propuesta-todo-es-un-nodo-plan.md)
13. **Pasos 14 y 15** (JSON, CLI, MCP): pueden esperar.

## Lo más crítico ahora

1. ~~**C0 · «Connected» verde con el servidor local caído; «Disk copy pending» sin causa**~~ **Resuelto en código** (`connectedState.ts` + `TopBarHub.tsx` muestran `Offline` y `SaveIndicator.tsx` muestra el error real; pendiente solo prueba visual de caída en vivo). [detalle](pendientes-sistema.md)
2. **A2 · Etiqueta de proveedor falsa** (2026-10-21): el faro pasó de Atlas a NanoGPT, se guardó como Atlas y el agente no avisó. Alerta que dice algo falso. [detalle](pendientes-agente.md)
3. **Probar en el sandbox lo hecho el 2026-10-23** (sin prueba visual ni LLM real): ajuste «Price margin», Nodes frenado por límite, puertos por resultado en Nodes, Designer D19–D28, «como antes · Cambiar» en la tarjeta del plan y A1 con un LLM real. Lista en [050](history/050-2026-10-W43.md#pendiente).
   Del mismo día, auditoría del Designer ([051](history/051-2026-10-W43.md#pendiente)):
   - Keep Opacity en capa de borde suave, normal y Multiply: los bordes no se aclaran.
   - Preset con textura muestra la textura.
   - Trazo con textura y presión simulada; un trazo fino muy largo con textura no tiene huecos.
   - Presión simulada con el touchpad, lento y rápido; mover «Speed influence».
   - Trim: capa de pintura vacía, rectángulo con trazo grueso, contenido > 8192 px (se rechaza con mensaje).
   - SVG con Glow: aviso; trazo de degradado semitransparente igual que en el editor.
   - Clic en la esquina de la caja de una elipse y dentro de un bucle libre no selecciona; cerca de una línea diagonal sí.
   - D30: icono de aviso en Layers con tooltip, al pulsar reintenta; pintar en ella avisa y no guarda nada.
   - Opcional: borrar el «Design 1» de prueba del sandbox.
4. **A3 y A4 · La tarjeta Keep/Change no nombra los dos proveedores y la prueba visual quedó a medias** (2026-10-21). Única falla del informe; 13 de 14 pruebas sin ver. Sin eso, ADR 0025 no está verificado en pantalla. [detalle](pendientes-agente.md)
5. **A5 · DeepSeek V4.1 Flash repite un plan roto sin `prompt`** (2026-10-21): la app debería cortar y decirlo, sin cambiar de modelo sola. [detalle](pendientes-agente.md)
6. **A6 · El agente se saltó las tomas en imagen que pediste** (2026-10-21): entregable equivocado. [detalle](pendientes-agente.md)
7. **B1 · Posible cobro de $0.068 por una generación interrumpida** (2026-10-16): sin comprobar en el panel del proveedor. [detalle](pendientes-agente.md)
8. **B2 · Arreglos del relay sin llevar a la app real** (2026-10-21): lo de NanoGPT no se guarda y caduca (sandbox: 2026-10-27). Tú dijiste que no es urgente; la fecha cuenta. [detalle](pendientes-agente.md)

Después, por riesgo: B3 (el presupuesto no es un máximo), B4 (gasto que cambió sin generar), A7 (plan inválido tras Continue), C1 (guardado, fase 2) y D14 (rendimiento del Designer).

## Archivos de detalle

- [pendientes-agente](pendientes-agente.md): agente (A1 a A24) y proveedores, precios y coste (B1 a B12).
- [pendientes-sistema](pendientes-sistema.md): datos y guardado (C0 a C6), calidad y pruebas (C7 a C14), funciones propuestas (F1 a F7), decisiones y ramas (G1 a G7).
- [pendientes-designer](pendientes-designer.md): Designer, formas, brocha y render (D1 a D70).
- [pendientes-gui](pendientes-gui.md): interfaz por espacios, Home, tarjetas del chat (39 filas; abiertas, prioridad y origen en su cabecera).
- [pendientes-cerrados](pendientes-cerrados.md): lo hecho, superado u obsoleto, con evidencia.
- Otras fuentes únicas: [render-estado](render-estado.md) (render y rendimiento, D14), [modelos-pruebas](modelos-pruebas.md) (A22), [fx-pruebas](fx-pruebas.md) (D16), [gui-cohesion-pruebas](gui-cohesion-pruebas.md) (cómo probar la interfaz).

## Lista abierta por área

### Agente (A) · [detalle](pendientes-agente.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| A1 | `confirm_settings` repetida: hecho en código, falta probar con LLM real | medio | 2026-10-22 |
| A2 | Etiqueta de proveedor falsa tras Atlas → NanoGPT | crítico | 2026-10-21 |
| A3 | Keep/Change no nombra los dos proveedores (falla del informe) | crítico | 2026-10-21 |
| A4 | Repetir la prueba visual del sandbox (1 falla, 4 dudosas, 9 sin ver) | crítico | 2026-10-21 |
| A5 | DeepSeek en bucle sin `prompt`: la app debe cortar y decirlo | crítico | 2026-10-21 |
| A6 | Tomas en imagen saltadas antes del vídeo | crítico | 2026-10-21 |
| A7 | «1 problem to fix» / «could not produce a valid plan» tras Continue | alto | 2026-10-21 |
| A8 | Decisión: tarjeta extra al nombrar un modelo | medio | 2026-10-21 |
| A9 | Probar vídeo con 3 referencias (tope de coste antes) | medio | 2026-10-21 |
| A10 | Sin comprobar: tope 1,5×, crédito vídeo/audio/máscaras, «cámbialo igual» | medio | 2026-10-21 |
| A11 | Tamaño del contexto del agente (37 000 a 50 000 tokens) | medio | 2026-10-21 |
| A12 | Paso 6 con LLM real sin ejecutar; `userPicked` usa `ctx.userText` | medio | 2026-10-19 |
| A13 | Notas de operaciones en inglés; falso positivo de continuidad | medio | 2026-10-20 |
| A14 | Cola de agentes («cuando X termine, haz Y»), sin código | medio | 2026-10-16 |
| A15 | Tras 038: triggers amplios, guías faltantes, fallback de realismo | medio | 2026-10-15 |
| A16 | `agentMetrics`, `realism` por op, UI de esfuerzos, selector de roles | bajo | 2026-10-14 |
| A17 | Precisión de `remove_bg`, `extract_frame`, `create_voice` | medio | 2026-10-08 |
| A18 | Cortes de `grid_split` con generación real | medio | 2026-10-07 |
| A19 | «Casa» cuenta como lugar (sin comprobar si sigue) | bajo | 2026-10-07 |
| A20 | Referencia a imagen anterior («de ella») no dispara la puerta | bajo | 2026-10-08 |
| A21 | Bucle de tarjetas con vídeo caro y P2 a P4 | medio | 2026-10-08 |
| A22 | Modelos y prompting: prueba visual de shot-consistency y ref-roles | medio | 2026-10-14 |
| A23 | Decisión: cápsulas de respuesta rápida | bajo | 2026-10-21 |

### Proveedores, precios y coste (B) · [detalle](pendientes-agente.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| B1 | Posible cobro de $0.068 por generación interrumpida | crítico | 2026-10-16 |
| B2 | Relay de NanoGPT sin llevar a la app real (caduca 2026-10-27 en sandbox) | crítico | 2026-10-21 |
| B3 | El presupuesto no es un máximo (avisa, se puede seguir) | alto | 2026-10-08 |
| B4 | Gasto $15.46 → $15.45 sin generar, sin atribuir | alto | 2026-10-21 |
| B5 | 3D (Tripo) «Failed to fetch»: host fuera de la lista, sin verificar | medio | 2026-10-18 |
| B6 | fal.ai sin probar; subir vídeos grandes | bajo | 2026-10-08 |
| B7 | Prueba con gasto real de voz y efectos (usuario) | medio | 2026-10-08 |
| B8 | Modelos `-spicy` excluidos de forma provisional | bajo | 2026-10-08 |
| B9 | «Download failed (404)» en sesión previa del sandbox | bajo | 2026-10-21 |

### Datos, guardado, calidad y pruebas (C) · [detalle](pendientes-sistema.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| C0 | ~~«Connected» verde con servidor caído~~ (arreglado en código; validar visual) | medio | 2026-10-21 |
| C1 | Guardado protegido, fase 2 y 3 (commit atómico, borrados, historial) | alto | 2026-10-16 |
| C2 | Probar «Delete all» y el webm real de H5 en el sandbox | medio | 2026-10-16 |
| C3 | Rescate de la pestaña abierta (probablemente obsoleto) | bajo | 2026-10-18 |
| C4 | Conflicto de guardado de las 17:49, sin analizar | medio | 2026-10-18 |
| C6 | Limpiar copias `data.bak-*` | bajo | 2026-10-08 |
| C7 | Unificar datos repetidos de proveedores | bajo | 2026-09-24 |
| C8 | Tests intermitentes con carga (4, 11 y `writer-lock` 15c) | medio | 2026-10-08 |
| C15 | CI: flujo en `.github/workflows` (el usuario activa Actions y protección de ramas) | medio | 2026-10-27 |
| C16 | ESLint gradual (propuesta del auditor externo) | bajo | 2026-10-27 |
| C17 | Probar en pantalla el cierre de gasto y la reconexión del cable sin salida | medio | 2026-10-29 |
| C18 | Investigar posible solapamiento de acciones con «Continue once» | medio | 2026-10-29 |
| C9 | Partir los 3 archivos de más de 30 KB (`context.ts`, `nanogpt.ts`, `shell.css`) | medio | 2026-10-07 |
| C10 | Cobertura por riesgo: recorridos completos en sandbox | medio | 2026-10-08 |
| C11 | Contraste de `--text-4` (2,8 a 3,7:1) | medio | 2026-10-07 |
| C12 | Carga de la app: paquete de 1,64 MB | bajo | 2026-10-08 |
| C13 | Medir por recorridos reales | medio | 2026-10-08 |
| C14 | Una regla, un propietario (sacar políticas del runtime) | medio | 2026-10-08 |

### Funciones propuestas (F) · [detalle](pendientes-sistema.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| F1 | Producción de varios planos revisable y retomable | medio | 2026-10-08 |
| F2 | De Nodes a la entrega (`join_clips` en Nodes, montaje mínimo) | medio | 2026-10-08 |
| F3 | Continuidad: revisión humana antes que automática | bajo | 2026-10-08 |
| F4 | Ejecución fuera de la pestaña | bajo | 2026-10-08 |
| F5 | Importar el `.zip` de datos | bajo | 2026-10-08 |
| F6 | Recortar un vídeo o quitarle el audio | bajo | 2026-10-08 |
| F7 | Quitar el fondo de un vídeo | bajo | 2026-10-08 |

### Decisiones del usuario y ramas (G) · [detalle](pendientes-sistema.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| G1 | Aprobación formal de ADR 0005, 0006, 0008, 0009 (y 0015) | medio | 2026-10-08 |
| G2 | Poner la app real al día (migra sus datos: copia y aprobación antes) | alto | 2026-09-25 |
| G3 | Publicar la app (plataforma, acceso, claves) | medio | 2026-09-25 |
| G4 | Estructura de QA con subagentes (sin comprobar si sigue) | bajo | 2026-10-09 |
| G5 | Sistema visual de tarjetas, pasos 3 a 5 y revisión visual | medio | 2026-10-20 |
| G6 | Sistema resuelve el modo claro a Claro (¿Blanco?) | bajo | 2026-10-21 |
| G7 | Pestaña «Look» en inglés (¿«Apariencia»?) | bajo | 2026-10-20 |
| G8 | `main` (local `549f450`, origin `22a94af`) sin actualizar; `origin/task/provider-plan` sin borrar; quitar el worktree `ogs-audit-8772f19` | medio | 2026-10-27 |

### Designer, formas, brocha y render (D) · [detalle](pendientes-designer.md)

| ID | Asunto | Prio | Origen |
| --- | --- | --- | --- |
| D29 | Borrar del disco los PNG de capas borradas o fusionadas (borrado de datos: pide aprobación) | bajo | 2026-10-23 |
| D31 | Opción «compatibilidad completa con Inkscape» al exportar SVG | medio | 2026-10-24 |
| D1 | Probar en el navegador brocha, zoom, modos, fusionar, rasterizar, espejo | medio | 2026-10-09 |
| D2 | Brocha SAI: mezcla húmeda, calidad, multiplicador de tamaño | medio | 2026-10-09 |
| D3 | Mismo campo fuera del Designer (preguntar antes) | bajo | 2026-10-09 |
| D4 | Presión con un lápiz real | medio | 2026-10-09 |
| D5 | Caché de FX con presupuesto de memoria (falta medir y liberar) | medio | 2026-10-09 |
| D6 | Máscaras: recorrido completo y sus dos contratos | medio | 2026-10-09 |
| D7 | Ajustes, grupos que componen y espacio de color | medio | 2026-10-09 |
| D8 | PSD y su promesa | medio | 2026-10-09 |
| D9 | Clics nativos en el menú FX cierran sin añadir capa | medio | 2026-10-09 |
| D10 | Prueba permanente con Inkscape | medio | 2026-10-11 |
| D11 | Nodos coincidentes a zoom bajo sin test propio | bajo | 2026-10-11 |
| D12 | Trazos raster antiguos se reconstruyen con diferencias | bajo | 2026-10-09 |
| D13 | Importar SVG de Inkscape con un archivo real | medio | 2026-10-13 |
| D14 | Render y rendimiento (render-estado: 18 + 9 pendientes) | alto | 2026-10-13 |
| D15 | Memoria del historial del Designer (parcial) | bajo | 2026-09-24 |
| D16 | Capas FX: plan de pruebas completo | medio | 2026-10-08 |
| D17 | Interfaz del Designer al estilo ibisPaint y Photoshop | medio | 2026-10-10 |
| D18 | Lineart que se deforma al encoger (10 % residual) | medio | 2026-10-13 |
| D32 | Slider de tamaño del trazo Lineart: un paso de deshacer por tick | bajo | 2026-11-01 |
| D33 | Borrar un trazo entero y deshacer no restaura la elección | bajo | 2026-11-01 |
| D34 | Edición de nodos dentro de Pen (figcraft) | medio | 2026-11-01 |
| D35 | Bote de pintura por región (figcraft) | medio | 2026-11-01 |
| D37 | Herramienta Width (figcraft) | bajo | 2026-11-01 |
| D38 | Espaciado de párrafo en el texto | bajo | 2026-11-01 |
| D39 | Trim, Merge y Crop del pathfinder | bajo | 2026-11-01 |
| D40 | Booleanas entre capas | medio | 2026-11-01 |
| D41 | Arrastrar las manijas de Bend | bajo | 2026-11-01 |
| D42 | Caras de un trazado que se cruza a sí mismo (selección Face) | medio | 2026-11-01 |
| D43 | Reconstrucción exacta de curvas: corregida en código y tests; falta prueba visual | medio | 2026-11-01 |
| D44 | Calibrar los presets de lápiz (precisión física) | medio | 2026-11-01 |
| D45 | Desviaciones de los dabs frente a MyPaint | bajo | 2026-11-01 |
| D46 | `raster.ts` en el límite de 30 KB | medio | 2026-11-01 |
| D47 | Rediseño del panel Edit/Move (espera aprobación) | medio | 2026-11-01 |
| D48 | Prueba visual de la disposición de la tarjeta Brush | bajo | 2026-11-01 |
| D49 | Objetivo de arrastre de grupo ~12 ms entre fotogramas | medio | 2026-11-04 |
| D50 | Revisión visual de ajustes rápidos, marquee y golpe; atajo de traza | medio | 2026-11-04 |
| D51 | Franja junto a la tarjeta del pincel que no pinta; círculo del pincel que desaparece | alto | 2026-11-05 |
| D52 | Sin ver: recalibración del frotado, presets propios y tecla repetida | alto | 2026-11-05 |
| D53 | Ajustes sin efecto con presets `lead` (siguen visibles) | medio | 2026-11-05 |
| D54 | Una pasada muy clara en 2H casi no se ve; grano grueso | medio | 2026-11-05 |
| D55 | Propuestas en espera: Size logarítmico, panel flotante, botones de capa | medio | 2026-11-05 |
| D56 | Código de GIMP sin leer (falta la ruta) | bajo | 2026-11-05 |
| D57 | Guardado sin capas sin explicar; deshacer solo en memoria (protegida) | alto | 2026-11-05 |
| D58 | Aceptar o rechazar la ADR 0028 | medio | 2026-11-05 |
| D59 | Latencia: eventos predichos y canvas desynchronized sin probar | bajo | 2026-11-05 |
| D60 | Menús del Designer: guías débiles en miniaturas pequeñas | bajo | 2026-12-13 |
| D61 | «1080×1080» recortado al pasar el ratón por una tarjeta estrecha | bajo | 2026-12-13 |
| D62 | Parpadeo de la lista de documentos al guardar plantilla de guías | bajo | 2026-12-13 |
| D63 | Miniatura de diseño carga capas al entrar en pantalla | bajo | 2026-12-13 |
| D64 | Copiar imagen del documento sin comando del agente | bajo | 2026-12-13 |

### Interfaz por espacios (GUI) · [detalle](pendientes-gui.md)

39 filas abiertas. Las de prioridad **alta** (origen 2026-10-16): la tarjeta «Plan … Revised» enorme para cambios pequeños, el «error al seleccionar varias» salidas (sin reproducir) y el borrado de capas y teclas de herramienta que nunca se ejecutan (`designerKeys.ts:87`, decisión tuya de no arreglar todavía). El resto es **medio** (sin ver en navegador, 2026-10-15 a 18) o **bajo** (diseño sin decidir: Studio estrecho, pestaña Projects, herramientas ancladas, persistencia de Grid/List). Incluye el plan de 4 bloques de la persona entusiasta (2026-10-17) y la evidencia de Reddit incompleta.
