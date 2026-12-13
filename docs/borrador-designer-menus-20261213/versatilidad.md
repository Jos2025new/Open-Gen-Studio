# Versatilidad de `task/designer-menus` frente a Illustrator, Canva, Inkscape, Figma y Affinity

Segunda ronda: 5 auditores Sonnet. **Aviso:** no tenían búsqueda web. Lo que dicen de otras apps sale de lo que ya saben y no está comprobado en la documentación oficial. Lo de OGS sí está leído en el código.

## 1. Matriz resumida por frente (OGS)

### Paletas y plantillas
| Capacidad | Illustrator | Canva | Inkscape | Figma | OGS |
|---|---|---|---|---|---|
| Paleta desde foto, asset o documento | sí | sí | parcial | plugins | **sí** (mediana) |
| Editar colores sueltos (añadir, quitar, reordenar, renombrar) | sí | sí | parcial | sí | **no** |
| Colores del documento en el selector | sí | sí | parcial | sí | **no** |
| Todas las paletas visibles a la vez | sí | sí | una, con selector visible | sí | **no** (solo la «activa») |
| Colores globales (editar la paleta actualiza las formas) | sí | parcial | parcial | sí | **no** (apply deja hex sueltos) |
| Recolor con vista previa y mapeo manual | sí | parcial | parcial | plugins | **parcial** (al más cercano, sin vista previa) |
| Aplicar a la selección | sí | sí | sí | sí | **parcial** (documento o capa) |
| Importar o exportar ASE, GPL, hex | sí | parcial | sí | plugins | **no** |
| Armonías de color | sí | sí | no | plugins | **no** |
| Plantillas con categorías, tamaño y miniatura al elegir | sí | sí | parcial | sí | **parcial** (lista de nombres en Document ▾ > New) |
| Marcadores de posición y redimensionar a otros formatos | parcial | sí | no | parcial | **no** |
| Plantillas de guías | no | no | no | estilos de grid | **sí** |

### Recorte, Shape Builder, cuchillo y booleanas
| Capacidad | Illustrator | Inkscape | Figma | Affinity | OGS |
|---|---|---|---|---|---|
| Máscara vectorial, varias recortadas, soltar | sí | sí | sí | sí | **sí** |
| Máscara con texto o sobre imagen | sí | sí | sí | sí | **no** |
| Máscara inversa | sí | sí | sí | sí | **no** |
| Máscara de opacidad o degradado | sí | sí | parcial | sí | **no** |
| Editar la máscara aislada | sí | parcial | sí | sí | **parcial** |
| Shape Builder entre capas | no | — | — | parcial | **sí (ventaja)** |
| Detección de huecos en Shape Builder | sí | no | no | no | **no** |
| Booleanas vivas (no destructivas) | parcial | no | sí | sí | **no** |
| Trim, Merge, Crop, Outline, Minus Back | sí | parcial | no | parcial | **no** (5 operaciones) |
| Dividir los objetos de abajo | sí | sí | sí | sí | **no** |
| Cuchillo con separación | no | no | no | sí | **oculto** (`cutGap`) |
| Cortar el documento en dos | no | no | slices | slices | **sí** |

### Reglas, guías, cuadrícula y páginas
| Capacidad | Illustrator | Inkscape | Figma | Canva | Affinity | OGS |
|---|---|---|---|---|---|---|
| Guías con bloqueo y posición numérica | sí | sí | parcial | no | sí | **sí** (el menú ignora el bloqueo) |
| Color de guía; guía desde un objeto | sí | sí | no | no | parcial | **no** |
| Rejilla de columnas, filas y márgenes | no | parcial | sí | márgenes | sí | **no** |
| Subdivisiones, cuadrícula de píxeles, ajuste a píxel | sí | sí | sí | no | sí | **no** |
| Cuadrícula isométrica | no | sí | no | no | sí | **no** |
| Cuadrícula por documento | sí | sí | por frame | — | sí | **no** (global) |
| Origen de regla movible | sí | sí | por frame | — | sí | **no** |
| Páginas o mesas reales | sí | sí | sí | sí | sí | **no** («+» crea otro documento) |

### Portapapeles y menú del objeto
| Capacidad | Illustrator | Inkscape | Figma | Canva | Affinity | OGS |
|---|---|---|---|---|---|---|
| El portapapeles del sistema manda (sirve entre pestañas y tras recargar) | sí | sí | sí | sí | sí | **no** (memoria de la pestaña) |
| Pegar SVG de otra app como formas | sí | sí | sí | — | sí | **no** |
| Pegar en el sitio, delante o detrás | sí | sí | parcial | no | sí | **no** (+12 px) |
| Duplicar (Ctrl+D) repitiendo el desplazamiento | sí | sí | sí | sí | sí | **no** (Ctrl+D deselecciona) |
| Pegar solo algunos atributos (relleno, trazo…) | sí | parcial | sí | no | sí | **no** (todo o nada) |
| Copiar como PNG o CSS | sí | sí | sí | parcial | sí | **parcial** (solo SVG) |
| Bloquear, ocultar, voltear, alinear, seleccionar igual en el menú | sí | sí | sí | sí | sí | **no** (el motor existe, el menú no lo ofrece) |

### Library
| Capacidad | Canva | CC Libraries | Figma | Affinity | OGS |
|---|---|---|---|---|---|
| Aplicar o usar desde la tarjeta | sí | sí | sí | sí | **no** (solo «Open») |
| Arrastrar al lienzo | sí | sí | sí | sí | **no** |
| Kit de marca con colores, fuentes y logos juntos | sí | sí | parcial | parcial | **parcial** (la paleta va aparte) |
| Carpetas, etiquetas, favoritos, recientes | sí | parcial | sí | parcial | **no** |
| Vínculo vivo (los cambios se propagan) | sí | sí | sí | parcial | **no** (siempre copia) |
| Una sola tienda con versiones y copias | — | — | — | — | **sí (ventaja)** |

## 2. Dónde están hoy las paletas
- **Módulo Color del panel derecho**: el selector «Active palette» queda al final, debajo del plano de color y los canales. Hace falta abrir el módulo y desplazarse. Ahí se crean («Palette from…») y se aplican («Apply palette to…»).
- **Selector de color**: las muestras de la paleta activa, al final, debajo de Recent y Saved. Solo sirve para elegir.
- **«…» de la página > Extract color palette.**
- **Library > filtro Palettes**: solo para ver, sin aplicar desde la tarjeta.
- Para borrar una paleta, primero hay que activarla.

## 3. Cruce de frentes

### Fortalezas que se repiten
1. **Paridad con el agente** en todos los frentes. Ninguna de las apps comparadas la tiene.
2. **Una sola tienda**: Library con versiones y copias, sin almacenes paralelos.
3. **Mezclar fuentes**: Shape Builder entre capas, paleta desde imagen, asset o documento, plantillas de guías, cortar el documento. Aquí OGS supera a Illustrator.
4. **Un solo paso de deshacer** por operación, recolor de píxeles incluido.

### Debilidades de capacidad que se repiten (la misma causa en varios frentes)
1. **Funciones que existen pero no se encuentran.** Paletas al fondo de los paneles. Plantillas sin miniatura. Tarjetas de Library que no actúan. Recorte sin atajo. Separación del cuchillo oculta. Alinear, bloquear, voltear y seleccionar igual fuera del menú del objeto. Es lo más barato de corregir y lo que más se nota.
2. **Todo es copia o destructivo; nada queda vinculado.** La paleta aplicada deja hex sueltos. Las booleanas destruyen las formas originales. Las plantillas son copias planas. La Library copia. Las apps profesionales ofrecen vínculos vivos. OGS ya tiene el mecanismo para colores (tokens de marca, `tokenBind`) y para formas compuestas (`objectGroups`).
3. **Granularidad gruesa.** Paleta sin edición color a color. Pegar propiedades todo o nada. Solo 5 operaciones booleanas. Guías sin color ni creación desde objeto.
4. **Sin intercambio con otras apps.** No importa ni pega SVG, no hay ASE/GPL, no copia como PNG/CSS, y Save to Assets solo guarda PNG. **Un único importador SVG** serviría para el pegado y para importar.
5. **Colocación y maquetación.** Sin páginas, sin pegar en el sitio, sin rejilla de columnas, sin cuadrícula de píxeles, cuadrícula global.

### Mejoras transversales (cada una extiende un mecanismo existente)
- **Selector de color único** con colores del documento (`vectorColorsOf`), todas las paletas y la marca. Sustituye la «paleta activa», el mismo modelo que Canva y Figma.
- **Importador SVG compartido** para el Ctrl+V de SVG ajeno, para importar archivos y para el formato propio del portapapeles.
- **Tokens como colores globales**: una paleta aplicada «enlazada» deja tokens en lugar de hex, y editar la paleta actualiza las formas. Extiende `tokenBind`.
- **Formas compuestas vivas** con `objectGroups` y el cálculo con `booleanShapes` cacheado, como hoy `clipLookup`.
- **Acciones en la tarjeta de Library** (Apply/Use) y miniaturas (`EntryThumb`) en los menús del Designer.

## 4. Páginas: dos arquitecturas para el spike
- **A. Páginas como documentos agrupados** (`pageSet` en `DesignDoc`). Sin migración y poco riesgo. Mantiene el historial por página, así que borrar o reordenar páginas **no** se deshace sin un historial de sesión aparte.
- **B. Documento con páginas** (`DesignDoc.pages[]`). Un historial por documento: borrar o duplicar una página se deshace, como en Canva e Illustrator. Coste y riesgo altos: todas las lecturas de `doc.layers`, el render, la exportación, la Library, el tablero de Studio y el agente.
- **Medición propuesta**, misma escena (10 páginas, 1080 px, 20 capas raster): tiempo de cambiar de página, memoria del historial tras 20 pasos, tiempo de exportar un PDF multipágina, líneas tocadas y tests rotos.
- Borrar en ambos casos: la página se deshace con Ctrl+Z y el documento entero va a una papelera.
