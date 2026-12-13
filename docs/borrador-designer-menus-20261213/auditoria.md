# Auditoría `task/designer-menus` (b4b9e750 sobre main 62031500)

7 auditores Sonnet de solo lectura, uno por frente. Los hallazgos marcados ✔ los he verificado yo en el código. Tests de los frentes ejecutados: unos 340, todos verdes. No se ejecutó `npm test` completo ni se abrió la app.

## 1. Ficha por feature

| Feature | Qué hace | Qué genera | Dónde se guarda | Quién lo muestra | Cómo |
|---|---|---|---|---|---|
| Plantilla de documento | Guarda el doc y abre copias con ids nuevos | Subject `moodboard` con `template:true` y versión con píxeles | Library, por la ruta normal | Document ▾ > Save as Template y New > From template; «…» de página; `designer.template.*` | Popover con nombre; lista dentro de New |
| Plantilla de guías | Guarda las guías y las reemplaza al aplicar (un undo) | `moodboard` con `template:'guides'` y doc sin capas | Library; se identifica **por nombre** | Tarjeta Guides, clic derecho en regla, `designer.guide.*_set` | Fila por plantilla y Delete en línea |
| Paletas | 6 incorporadas más las guardadas; activa; extraer de capa, asset o doc; aplicar por color más cercano | `design-system` con `palette:true` y tokens c1..cn | Library; id activo en `ui.palettes.active` (persiste) | PalettePanel (Color), popover de color, «…» > Extract, 8 comandos | Panel con select, muestras y botones |
| Máscara de recorte | La forma de abajo o de arriba recorta a las demás | `clipBy` / `isClip` y un objectGroup «Clip group» | JSON de la capa vectorial, un undo | Menú del objeto > Clipping, More, `designer.clip.*` | `ctx.clip`; SVG `<clipPath>` |
| Shape Builder | Une o borra caras entre capas; descarta piezas finas | Paths nuevos con `restyle` | Capas vectoriales, un undo | Shift+M, entrada propia, `designer.shape.build` | Overlay con caras resaltadas |
| Cuchillo | Corta con línea libre o recta (Shift); puede partir el documento | Piezas: la primera conserva el id; o 2 documentos nuevos | Capas, un undo; partir el doc no se deshace | Shift+K, `designer.knife.*`; ningún menú | Rastro polyline, sin vista previa de piezas |
| Iconos booleanos | Iconos propios (Divide ya no son tijeras) | — | — | BooleanOps y menú | Sin prueba visual |
| Salir de la edición de nodos | Un clic sin arrastre fuera de la caja sale | Nada (los nodos ya estaban confirmados) | — | PathNodes y MultiPathNodes | La barra de nodos desaparece |
| Menú de regla y guía | Properties, Save as template, Delete guide, Clear all | — | `doc.guides` | Clic derecho en regla o guía | ContextMenuShell |
| Cuadrícula | Mostrar, separación 1–2000, imán | `ui.showGrid`, `gridSize`, `snapByMode[m].grid` | showGrid y gridSize persisten; **el imán no** | Tarjeta Guides, `designer.grid.set` | Líneas grises de 1 px, solo sobre la página |
| Iconos de página + y … | + crea un doc igual; … reúne acciones del documento | Un DesignDoc nuevo en la sesión | `session.docs` | Esquina de la página, `designer.doc.*` | Botones de 24 px con popover |
| Portapapeles de objetos | Copia y pega objetos y propiedades; Change object; Save to Assets | `held` en memoria y SVG en el portapapeles del sistema; asset PNG | Memoria de la pestaña (no sobrevive a recargar); asset en IDB y Library | Ctrl+C/V, menú del objeto, 6 comandos | Toasts |
| Menú del objeto | Arrange, Clipping, Boolean, Group, Copy, Change, Save | — | — | Clic derecho sobre una forma (no en el Designer embebido) | Menú con submenús; solo ratón |
| 36 comandos del agente | 27 de herramientas + 3 de clip + 6 de objeto | `{ok, results}` / error con motivo | Registro; hash de esquemas en test | Agente (`run`, valida con zod) | Descripciones en inglés |
| Library: filtros y miniaturas | Filtros Templates y Palettes; miniaturas reales | Nada guardado: las miniaturas se dibujan al vuelo | Memoria | GalleryPanel, EntryThumb | Tarjetas |

## 2. Hallazgos por gravedad

### Críticos: datos o entregable incorrecto
1. ✔ **El recorte se rompe al cortar.** Cuchillo, Shape Builder y booleanas pasan por `restyle`, que quita `clipBy`/`isClip` a las piezas nuevas (`shapeBoolean.ts:46-51`), y no llaman a `tidyClips`. Resultado: piezas pintadas fuera de la máscara, mitades de máscara visibles y máscaras huérfanas invisibles pero seleccionables. Sin test.
2. ✔ **Copiar pierde las flags.** Una copia de paleta o plantilla pierde `palette`/`template` (`libraryVersions.ts:245`). Sale de su filtro, y una copia de paleta puede **convertirse en la marca** si no hay kit activo (`tokenBind.ts:263`). Es el fallo que `745b0d18` dice cerrar.
3. ✔ **Pegar propiedades borra lo que el origen no tiene** (`objectClipboard.ts:104-109`). Copiar el aspecto de una línea a un rectángulo le quita el relleno.
4. ✔ **El menú de guía ignora «Lock guides»** (`GuideContextMenu.tsx:28-29`). Es una promesa rota.
5. ✔ **Una plantilla de guías aplicada a otro tamaño de página** copia las posiciones absolutas (`guideTemplates.ts:51-55`). Las guías quedan fuera de la página, sin aviso.
6. ✔ **Ctrl+V no hace nada** si el texto del portapapeles ya no es exactamente el SVG copiado (`designerClipboard.ts:37`). No avisa, y el «Paste object» del menú sí pega.
7. ✔ **El agente no puede seleccionar formas.** Ningún comando lo hace. `clip.*`, `object.copy/paste_style/replace/save_asset` responden «Pick the shapes first». La paridad está rota.

### Velocidad (una UI que se ralentiza con el uso es el bug principal)
8. ✔ **Miniaturas de Designs.** `ensureBuffers` decodifica los rasters a tamaño completo y los deja en memoria global. La caché es por objeto, así que cada edición redibuja. No hay límite de concurrencia (`docThumb.ts:24`).
9. ✔ **Extraer una paleta de un asset** hace `getImageData` a tamaño completo (`palettesAsset.ts:12,17`). Con 8k×8k son unos 256 MB.
10. **Cuadrícula.** El dibujo no se recorta a la vista. El imán se corta en 200 líneas sin aviso. Las líneas se registran como `source:'guide'`. El cuchillo usa `ids.includes`, que es O(n²).

### UX
11. Menús contextuales sin teclado (flechas, Enter, submenús, `role=menuitem`).
12. Salir de la edición de nodos también con Shift o Ctrl+clic. El clic en vacío ya no deselecciona nodos.
13. El cuchillo usa `ui.cutGap`, un slider oculto en el modo Cut de nodos.
14. Guardar una paleta la activa sola. «Nothing to recolor» no dice que se saltaron capas bloqueadas u ocultas.
15. Topes silenciosos en la interfaz: 60 imágenes en el selector de paleta, 12 «últimos» en Change object (y no ordenados por fecha).
16. El pegado se coloca a +12·n px del original, no en la vista. El contador no se reinicia entre documentos.
17. Plantillas por nombre: con nombres duplicados se aplica o borra la primera, y guardar con un nombre existente sobrescribe sin avisar.
18. La flag `template` se pone después de `saveAsNew`, así que la operación no es atómica (D62). La de paletas sí va en `createItem`.
19. «New artboard» crea otro documento; no hay mesas en el lienzo.
20. Borrar un documento no tiene deshacer. Ya pasaba en main; la rama solo añade la entrada desde «…».

### Tests y docs
- Lógica bien cubierta, pero unos 20 componentes sin test (menús, DocPageActions, PalettePanel, miniaturas). Sin E2E. Sin prueba de recarga de las flags. Sin test de recorte combinado con cuchillo, builder o booleana.
- `cfb40c03` reescribió el oráculo antiguo `old-pathBoolean.ts` para que coincida con lo nuevo. Ya no demuestra equivalencia.
- Doc: «37 commits» (son 39) y «27 comandos» (son 36). `booleanas.md:15,62` está obsoleto. La guía dice que el SVG copiado «se pega en otros programas» (se escribe como texto). El aviso de Boolean no existe. El tecnico-2 atribuye la detección de guía a `stageContextPick`. Rutas de plantillas de guías mal citadas. «1080×1080 se recorta» sigue listado como limitación.
- Tres archivos a menos de 1,1 KB del tope de 30 KB: `render.ts`, `docs/README.md`, `docs/pendientes.md`.

## 3. Fortalezas
- Una sola persistencia: paletas y plantillas van por la Library existente. Serialización, baseAt, copias y rechazo de pérdida masiva intactos. Sin datos nuevos ni migración. `server/`, `disk` e `idb` sin tocar.
- Un undo por operación en todo el motor; el recolor también restaura los píxeles.
- Esquemas de comandos estrictos, `available()` con motivo, hash actualizado, `check-commands` y `check-docs` pasan.
- KISS real: marco de menú, submenú, hook de overlay y `copyOf` compartidos. Fusiones limpias. Sin `confirm()` nativo.
- Doc cruzada completa: ficha, guía, CHANGELOG, historia y pendientes (D60–D64), coherentes entre sí salvo las cifras.

## 4. Causas de fondo (cruce de frentes)
- **A. Invariantes que cada operación debe cuidar por su cuenta** (recorte, bloqueo de guías, claves de aspecto). Cada herramienta nueva las rompe (hallazgos 1, 3, 4). → Un punto único: `replaceShapes` normaliza el recorte; el motor de guías respeta el bloqueo.
- **B. Identidad débil** (nombre en lugar de id; flags que se pierden al copiar o llegan tarde) (2, 5, 17, 18).
- **C. La UI no pasa por los comandos.** Menú y atajo divergen (6). El agente no ve la selección (7). El bloqueo se comprueba en un sitio sí y en otro no (4).
- **D. Caché por objeto y trabajo a tamaño completo** (8, 9, 10).
- **E. Tests de función pura sin el cableado ni la recarga.**
