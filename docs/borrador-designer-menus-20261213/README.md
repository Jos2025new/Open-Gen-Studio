# BORRADOR TEMPORAL: Designer menus, trabajo del 2026-12-13

> **Nota: esto está a medias.** Esta carpeta es referencia del estado actual y tiene un nombre temporal. Falta todavía:
> - lo de la sección «Pendiente»;
> - integrar estos textos en la documentación definitiva (historial, features, guía de usuario);
> - borrar esta carpeta después.
>
> Rama: `task/designer-menus`, sin fusionar en `main`.

## Contenido de la carpeta
- [auditoria.md](auditoria.md): auditoría inicial de la rama, con ficha por feature, severidades y causas.
- [versatilidad.md](versatilidad.md): comparación con Illustrator, Inkscape, Figma y Canva. Las afirmaciones sobre esas apps son de conocimiento y no se verificaron en la web.
- [pages-lienzo-infinito-brief.md](pages-lienzo-infinito-brief.md): el modelo de pages decidido y el mapa de acoplamientos con archivo:línea.
- [traspaso.md](traspaso.md): estado exacto, ramas y siguiente paso, para otro modelo.

## Cómo se trabajó
1. **Auditoría:** varios Sonnet revisaron cada frente y yo crucé los resultados y comprobé en el código los hallazgos críticos.
2. **Decisiones del usuario:**
   - el portapapeles del sistema manda;
   - las plantillas de guías se escalan;
   - pages desde ya;
   - borrar una page se puede deshacer y borrar un documento lo manda a una papelera;
   - fuera la «paleta activa».
3. **Construcción por lotes:** cada lote en su propio worktree, construido por un modelo y revisado por otro distinto antes de fusionar. Cada lote se fusionó en `task/designer-menus` solo después de corregir lo que encontró la revisión.

## Logrado (fusionado en `task/designer-menus`, 476b6aae)
- **Lote 1, datos:**
  - El recorte (`clipBy`) sobrevive al cuchillo, al Shape Builder y a las booleanas.
  - Combinar formas de recortes distintos se niega y explica por qué, y si una máscara se vacía se avisa.
  - Copiar en la Library conserva las marcas de paleta y plantilla.
  - Pegar propiedades solo cambia lo que admite el tipo de origen.
  - El bloqueo de guías se respeta.
  - Las plantillas de guías se escalan a la page y se identifican por id.
- **Lote 2, velocidad:**
  - Las miniaturas usan superficies propias (`thumbSurface`): antes retenían unos 2400 MB de buffers del editor y ahora ninguno.
  - Las miniaturas decodifican 108 veces menos píxeles, con caché LRU y un máximo de 2 trabajos a la vez.
  - Las paletas leen los píxeles a 256 px.
  - La cuadrícula solo se dibuja en lo visible, y su imán se guarda por modo.
  - Esas cifras se midieron con decodificación simulada, no en la app.
- **Lote 3, portapapeles:**
  - Ctrl+V lee el portapapeles del sistema, incluido el SVG de otras apps.
  - Ctrl+Shift+V pega en el sitio y Ctrl+D duplica.
  - Ctrl+Shift+A o Esc deseleccionan.
  - Pegar propiedades funciona por partes (Ctrl+Alt+V las pega todas) y hay Copy as PNG.
  - La caja de exportación incluye el trazo, el desenfoque y los marcadores.
- **Lote 4, superficie:**
  - El selector de color muestra los colores del documento, los de la marca y cada paleta.
  - Cada paleta tiene su menú para aplicarla al documento, a la capa o a la selección, editarla, renombrarla, borrarla o exportarla como .gpl.
  - Las tarjetas de la Library actúan.
  - El menú del objeto suma Flip, Align, Select same, Lock y Hide.
  - Ctrl+7 y Ctrl+Alt+7 crean y sueltan el recorte (sin AltGr). El cuchillo tiene ajuste de separación (Gap).
  - Los menús se manejan con teclado.
  - La lista de los assets más nuevos lleva «More…».
- **Lote 5, agente:**
  - Nuevos comandos `designer.object.pick`, `group`, `ungroup` y `restack`, con las reglas de la interfaz: bloqueos, ocultos y grupos.
  - `designer.guide.move`.
  - `designer.palette.update` y `designer.palette.export`.
- **Comprobaciones:**
  - Exportaciones muertas eliminadas.
  - Ciclos de importación resueltos: `thumbSurface` es una hoja y `DEFAULT_GRID` está en `storeBindings`.
- **Tests:** el `npm test` completo dio 6194 tests correctos y 1 fallo, una referencia de línea en un documento. Está corregida y su archivo pasa 19 de 19. La suite completa no se ha vuelto a correr.

## Pendiente
- **Pages al estilo Inkscape:**
  - Un lienzo infinito con varias pages; cada page es un rectángulo con fondo opcional.
  - Los objetos pueden estar dentro o fuera de cualquier page.
  - Se exporta una page, todas, la selección o un objeto, cada uno con o sin fondo.
  - Un solo historial y sin migración de datos.
  - Interoperabilidad con Inkscape e Illustrator mediante SVG.
  - Estado: diseño decidido. La prueba medida (dibujar un rectángulo acotado o solo lo visible) se detuvo al empezar: rama `task/dm-lienzo-spike`.
  - Descartado: las pruebas anteriores de pages como documentos, en las ramas `task/dm-paginas-a` y `task/dm-paginas-b`.
- **Papelera** para los documentos borrados.
- **Lote 7:**
  - Vista previa de recolorear e importar paletas.
  - Más operaciones de Pathfinder: trim, minus back, crop y outline.
  - Máscara inversa y dividir los objetos de debajo.
  - Cuadrículas de columnas y filas, una cuadrícula por documento, color de guía y guía a partir de un objeto.
- **Lote 8, necesita una decisión del usuario:** enlaces vivos, es decir:
  - colores globales;
  - booleanas vivas;
  - marcadores de plantilla;
  - máscaras de degradado.
- **Lote 9:**
  - Historial y guía de usuario.
  - Restaurar el oráculo `tests/fixtures/old-pathBoolean.ts` y añadir tests de componentes de interfaz.
  - Archivos cerca de 30 KB: `render.ts` (29992 B), `docs/README.md` y `docs/pendientes.md`.
- **Restos conocidos:**
  - Pegar propiedades no tiene parte «Texto».
  - El SVG pegado pierde la opacidad, el modo de fusión, lo oculto y los grupos.
  - «More…» se despliega en el sitio en lugar de abrir un selector de la Library.
- **Sin hacer:** prueba visual en la app, `npm test` final y fusión en `main` (requiere el sí del usuario).
