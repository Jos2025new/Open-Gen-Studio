# 089 · Designer: menú del objeto, recorte, cuchillo, páginas, plantillas, paletas y miniaturas (2026-12-13)

Rama: `task/designer-menus` (39 commits iniciales sobre `main`, HEAD `d66d2fa3` antes de esta documentación; continuada en [090](090-2026-12-W50-pages-trash-lote7.md)). Evidencia del momento, no estado actual. Ficha del comportamiento y su código: [designer-menus](../features/designer-menus.md); guía de uso: [designer-guia-usuario](../designer-guia-usuario.md#menú-del-objeto-y-recorte); novedades para quien usa la app: [CHANGELOG](../../CHANGELOG.md).

## Alcance

Trabajo de Designer sin proveedores de pago ni `data/`. Del almacén solo toca `src/store/persistUi.ts` y `src/store/store.ts` (campos de interfaz `palettes`, `showGrid`, `gridSize`), más estilos y `scripts/map-contracts.mjs`; no toca `server/`, `disk.ts` ni `idb.ts`. Plantillas, paletas y guías se guardan como entradas de la Library, con su contrato de entradas existente.

## Commits, por etapa

| Etapa | Commit | Qué es |
| --- | --- | --- |
| Plantillas y paletas | `fa5432ce` | Plantillas de documento (`Save as Template`, `New > From template`) y de guías |
| | `4cd13039` | Paletas: seis juegos, paleta activa, desde imagen, asset o documento (mediana) y aplicar a documento, imagen o copia de asset |
| | `d244c207` | Exportaciones sin uso fuera; mapa regenerado |
| Recorte | `da8fa112` | Máscaras de recorte vectoriales: `clipBy`/`isClip`, recorte en el lienzo y `clipPath` en SVG |
| | `ea8e47ee` | Comandos `designer.clip.below/top/release` y entradas del menú Más |
| | `88feb540` | Geometría de recorte pura (sin store; rompe el ciclo con la exportación), `render.ts` bajo 30 KB, hash de esquema y mapa |
| Cuchillo y Shape Builder | `55919609` | Shape Builder que funciona (selección dentro de la herramienta, varias capas, caminos abiertos, color arriba/abajo/actual, fragmentos finos fuera, entrada propia) y Cuchillo (Shift+K, varios objetos, cortar el documento) |
| Edición de nodos | `bbf19511` | Un clic sin arrastre en espacio vacío sale de la edición de nodos |
| Reglas, guías y cuadrícula | `b65820ef` | Clic derecho en regla o guía: propiedades, guardar como plantilla, borrar guía, borrar todas |
| | `6d7b168d` | Cuadrícula de página: mostrar, espaciado y ajuste, dibujada y en la sesión de snap |
| Menú del objeto | `eeaca01e` | Portapapeles de objetos (copiar/pegar objeto y propiedades), sustituir por imagen de la Library, guardar en Assets; `designer.object.*` |
| | `6d30a77c` | Iconos booleanos coherentes en todos los juegos; `Divide` deja de ser unas tijeras |
| | `90515c2a` | Menú de clic derecho del objeto: Arrange, Clipping, Boolean, Group, Copy, Change object, Save to Assets |
| Iconos de página | `de0b2524` | `+` y `…` sobre la página; funciones de motor `docPages` |
| | `ec8c4124` | Comandos del menú en snake_case, exportaciones muertas fuera, recuentos y mapa |
| | `1d39f1a7` | Botones de página en rem (comprobación de unidades CSS) |
| Pruebas y arreglos | `38b3b675` | Tests adversariales del menú (recorte, portapapeles, cuchillo, builder, paletas, páginas, salida de nodos) |
| | `3216a1e9` | Copias con su propia base de pintura y recortes reasignados, grupos de recorte, rechazo de forma ya recortada, arreglos de paletas, portapapeles y menú |
| | `cfb40c03` | Expectativas de tests tras la caja de herramientas, el hash de comandos y la referencia de piezas finas; mapa |
| | `dbbf2f65` | Formas elegidas en una capa vectorial se copian como objetos aunque quede selección de píxeles (hallazgo de la pasada de usuario nuevo) |
| | `082b41b0` | `Basic` es la paleta activa hasta que el usuario elija otra o `None` (hallazgo de las capturas antes/después) |
| KISS/YAGNI | `5d699b44` | Un solo `replaceAcross` para resultados de formas; paletas con `lib/color`; sin topes a paletas ni guías guardadas |
| | `fe472910` | Cuchillo y Shape Builder comparten un hook de superposición |
| | `116bcb16` | Caparazón de menú, `MenuSub`, `BOOL_ICONS`, formulario de plantilla de guías y borrador de paleta compartidos; ids nuevos con `freshShapeIds` |
| | `e2e8036a` | Un `copyPickedObjects` para Ctrl+C, copia de capa vectorial y el menú |
| | `daf689c4` | Cuchillo con `builderSet` y `allClosed` compartidos; `copyOf` con un `copyLayerPixels` común; código muerto fuera |
| Comandos del agente | `255a8e17` | 27 comandos nuevos (booleanas, builder, cuchillo, paletas, plantillas, documentos, guías, cuadrícula), paridad ADR 0030 |
| | `643b1735` | Puntos como `{x, y}`, colores hex con patrón y ejemplo, generador de humo con ejemplos del esquema, hash |
| | `76a826a8` | Test del hash de esquema tras los cambios anteriores |
| Almacenamiento en Library | `cc6b9d0a` | Paletas y plantillas de guías son entradas de la Library, con filtros `Templates` y `Palettes`; `ui.guideSets` y paletas guardadas en `ui` fuera |
| | `f7778c1e` | Test de filtros en su propio archivo (el de panel queda bajo 30 KB); mapa |
| | `745b0d18` | Una paleta guardada no es una marca (marcada al crearla; nunca marca en uso) |
| Miniaturas | `815ef8ed` | Miniaturas reales: diseños (página perezosa y en caché), plantillas (página o guías) y paletas (bandas) |
| | `d66d2fa3` | Las cifras de las tarjetas ocupan las columnas necesarias: «1080×1080» ya no se corta en Library ni en Sessions |
| Fusiones internas | `ea5c92c4`, `a1ecbb5f`, `4ede4f6a` | Fusiones de `task/designer-menus-b` en la rama |
| Documentación | este commit | Ficha, guía, técnico, CHANGELOG, pendientes e índices |

## Comandos del agente (ADR 0030)

36 `designer.*` nuevos, de 60 a 96: `clip` 3, `object` 6, `shape` 2, `knife` 2, `palette` 8, `template` 3, `guide` 9, `grid` 1, `doc` 2. Todo gesto nuevo tiene comando salvo copiar la imagen del documento al portapapeles (exige un gesto). Nota en [0030](../decisions/0030-nucleo-de-comandos.md). Aclaración (lote 5): la paridad es de motor; la interfaz no llama a `invoke`. El lote 5 añadió `designer.object.pick|group|ungroup|restack` y `designer.guide.move`.

## Evidencia

- `npm test` completo en verde: 851 archivos, 6.104 tests, antes de esta documentación. Los tests nuevos o ampliados, por función, están en la [ficha](../features/designer-menus.md); tres son adversariales (`tests/adversarial-designer-menus-*.test.ts`) y uno recoge los arreglos de la revisión (`tests/designer-menus-b-fixes.test.ts`).
- Revisión de un Opus independiente y tests adversariales: sus hallazgos se corrigieron en `3216a1e9`.
- Pasada de usuario nuevo (Haiku, sin contexto, con el sandbox): encontró la copia de formas con selección de píxeles sobrante (`dbbf2f65`).
- Capturas antes/después de la misma escena (`main` frente a la rama): encontraron que `Basic` no era la paleta activa al empezar (`082b41b0`).
- Dos auditorías KISS y YAGNI: los cinco commits de «KISS/YAGNI» de la tabla.
- No hecho: prueba E2E en navegador de cada menú; ejecución con un modelo real del agente sobre los 27 comandos nuevos (solo prueba de humo y de esquema).

## Decisiones del usuario

- Conservar todos los puntos de entrada (menú, barra, icono, atajo); la auditoría quita código repetido por debajo, no entradas de interfaz.
- Paridad con el agente: todo gesto nuevo tiene comando (ADR 0030).
- Sin topes de datos: ni a paletas guardadas, ni a plantillas de guías, ni a documentos.
- Una paleta guardada no es una marca.

## Pendiente

- Las guías se ven débiles en miniaturas pequeñas (D71).
- «1080×1080» se recorta con puntos suspensivos al pasar el ratón por una tarjeta estrecha (D72).
- Guardar una plantilla de guías hace parpadear la lista de documentos (D73).
- La miniatura de un diseño carga los píxeles de sus capas al entrar en pantalla (D74).
- Copiar la imagen del documento al portapapeles no tiene comando (exige un gesto del usuario).
- Las booleanas siguen limitadas a una capa (D40); Trim, Merge y Crop siguen sin hacer (D39).
- Fusión a `main`: pendiente de la decisión del usuario; la rama queda lista con `npm test` en verde.
