# Importar SVG de Inkscape

El Designer importa `.svg` (botón «Import image») como un diseño nuevo; el área de nodos lo toma como una imagen PNG aplanada (mismo saneado). Código en `src/engine/design/svgImport/`. Prueba con un SVG de Inkscape escrito a mano: [tests/fixtures/inkscape-sample.svg](../tests/fixtures/inkscape-sample.svg) en [svg-import.test.ts](../tests/svg-import.test.ts); resvg real, en [svg-import-resvg.test.ts](../tests/svg-import-resvg.test.ts). Nunca se probó en un navegador real (regla del puerto 5183): la ruta de rasterizado por navegador (`new Image()`) solo está comprobada con un doble.

## Orden

1. **Saneado** (`sanitize.ts`, DOMParser `image/svg+xml`): se eliminan `script`, `foreignObject`, `iframe`, `object`, `embed`, audio/vídeo, animaciones (`animate*`, `set`), atributos `on*`, valores `javascript:`, todo `href`/`xlink:href`/`url()` que no sea `#id` o `data:image/…`, `@import` y `@font-face`. Se rechazan entidades (`<!ENTITY`), archivos de más de 25 MB y de más de 200 000 elementos. El aviso dice qué se quitó.
2. **Recorrido** (`structure.ts`, `styles.ts`, `transforms.ts`): estilos de atributos, `style=""` y `<style>` (selectores de etiqueta, clase, id y compuestos; los de descendiente se ignoran y se avisa), herencia, matrices compuestas, `viewBox` y unidades (mm, in…). Un SVG de más de 8192 px por lado se reduce.
3. **Formas** (`shapes.ts`, `pathData.ts`) o **rasterizado** (`rasterize.ts`), en orden de pintado.

## Qué se conserva

| SVG | OGS |
| --- | --- |
| `<g inkscape:groupmode="layer" inkscape:label>` | Capa con ese nombre. Si sale en varias capas (imágenes entre sus formas, subcapas), una carpeta con su nombre |
| `<g>` | Grupo de objetos dentro de su capa, anidado como en el SVG, con su nombre, opacidad y mezcla. Un `<g>` sin nombre ni ajustes alrededor de un solo elemento no crea grupo |
| `inkscape:label`, `data-name`, o un `id` que no sea el automático de Inkscape (`rect123`) | Nombre de la capa, el grupo o la forma |
| `display:none` | Capa, grupo o forma ocultos |
| `sodipodi:insensitive` | Capa, grupo o forma bloqueados |
| `opacity` de una forma | Va a su relleno o a su trazo si solo tiene uno (misma imagen); con ambos, o con `mix-blend-mode` propio, un grupo de uno la lleva |
| `clip-path` rectangular que no corta nada (la página, un marco de Figma, la caja de Canva) | Se ignora; no rasteriza |
| Formas consecutivas de la misma capa | Una capa vectorial |
| rect (x, y, w, h, rx, ry), circle, ellipse, line, polyline, polygon | Rectángulo, elipse, línea o trazado editable |
| path | Trazado con `d` completo (relativos, H, V, S, T y arcos pasan a M L C Q Z; los arcos, a Béziers). Paths compuestos > 20 000 caracteres se parten por subpath (conservando huecos `evenodd`); solo un subpath indivisible > 20 000 se rasteriza |
| fill, stroke, stroke-width, linejoin, linecap, miterlimit, dasharray y dashoffset (en anchos de trazo), paint-order | Los mismos campos de la forma. Sin valor, SVG usa unión inglete y punta recta (no las de OGS) y se escriben así |
| fill-opacity, stroke-opacity (y el alfa de rgba) | `fillOpacity`, `strokeOpacity` |
| fill-rule evenodd | `fillRule: 'evenodd'` |
| `filter` con un solo `feGaussianBlur` (σ igual en x e y) | `blur` (σ), como indica [inkscape-formas.md](inkscape-formas.md) |
| transform | Escala y traslación van a la geometría; giro e inclinación de rect y elipse, a `rot`; en trazados, a los puntos |
| `linearGradient` o `radialGradient` (`userSpaceOnUse` y `objectBoundingBox`), `spreadMethod` pad (o ausente), paradas propias o heredadas por `href`/`xlink:href`, `gradientTransform` afín y foco sin mover | Degradado editable en coordenadas de página (`fillGradient`, `strokeGradient`; [gradients.ts](../src/engine/design/svgImport/gradients.ts)). Radial no uniforme (caja no cuadrada o `gradientTransform` sesgado) o con foco movido: se rasteriza |
| `<text>` y `<tspan>` (y capas OGS con `data-ogs-text`) | `TextLayer` editable con `runs[]`, multilínea, alineación, `letterSpacing`, enlaces y `transform` ([text.ts](../src/engine/design/svgImport/text.ts)). Solo `<textPath>`, escritura vertical, `flowRoot`, filtros/máscaras o métricas por glifo (`dx`/`dy` múltiples, `textLength`) caen a raster |
| `<g>` o `<svg>` con `data-ogs-code` | `VectorLayer` paramétrico con `codeSpec` y enlace `textLayerId` remapeado ([codeMeta.ts](../src/engine/design/svgImport/codeMeta.ts)) |
| `use` y `symbol` dentro del documento | Se expanden en su sitio (con `x`, `y`, `viewBox`) |

## Qué se rasteriza

Solo ese elemento, con su estilo heredado, en su caja ya transformada, como capa de píxeles en su posición y orden: relleno o trazo con **gradiente** no convertible (`spreadMethod` reflect o repeat, foco movido, radial no uniforme) o **pattern**, **texto no representable** (`textPath`, escritura vertical, `flowRoot`, métricas por glifo), **clip-path**, **mask**, **filtros** que no sean un desenfoque simple, **markers** externos, **image**, o un subpath indivisible de más de 20 000 caracteres. Un `<g>` con filtro, clip-path o máscara se rasteriza entero. Motor: resvg-wasm (MPL-2.0, carga diferida) y, para texto o si falla tras tres intentos, el navegador con el SVG saneado del elemento.

## Limitaciones

- Texto y demás dejan de ser editables (píxeles a escala 1 de la página; tope de 16 Mpx por elemento).
- Una imagen (texto, gradiente no convertible, grupo con filtro) dentro de un grupo lo parte: la imagen va en su capa con la opacidad de los grupos de encima, y el grupo sigue en la capa siguiente.
- Las puntas de flecha de otros programas se rasterizan; las que escribe OGS vuelven como puntas ([intercambio](intercambio-svg.md)).
- El grosor de trazo con escala no uniforme usa la escala media (el modelo no lo distingue).
- El `<svg>` anidado no recorta a su viewport.
- Cada SVG crea un diseño nuevo; el diseño actual no se toca.
