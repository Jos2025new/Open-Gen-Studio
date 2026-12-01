# Revisión de layout del Designer: Panel Rail y módulos

**Base:** `4c8c7027` · **candidato:** `ea760f19` (`task/right-panel-modular`) · **alcance:** inspección estática del layout y controles del panel modular completo.

## Resultado

Encontré dos problemas concretos en la superficie nueva: el ajuste del inspector al lado izquierdo no se aplica al panel expandido en ventanas estrechas, y los controles de redimensionado de módulos solo funcionan con puntero. No encontré una colisión demostrable en el orden de capas ni controles visualmente duplicados en el código inspeccionado.

## Hallazgos

### P2 · El inspector expandido no se mueve al lado izquierdo a 540 px o menos

**Confianza: alta.** La opción está disponible en el menú del rail ([PanelRail.tsx](../../../../src/components/designer/PanelRail.tsx#L244)). El panel se renderiza después del escenario como el último hijo de `.designer` ([DesignerWorkspace.tsx](../../../../src/components/designer/DesignerWorkspace.tsx#L151), contenedor flex en [designer.css](../../../../src/styles/designer.css#L1)). Su posicionamiento absoluto como panel lateral solo se declara dentro de `@media (min-width: 541px)` ([layers-peek.css](../../../../src/styles/layers-peek.css#L11)). En el breakpoint móvil el panel conserva `position: relative`; la nueva regla de lado izquierdo solo le asigna `left: 0.375rem` y `right: auto`, sin sacarlo del flujo ni cambiar su orden ([right-panel-modular.css](../../../../src/styles/right-panel-modular.css#L652)). Así que el panel expandido permanece al final del flex, a la derecha del escenario, en vez de trasladarse a la izquierda. La preferencia sí cambia para el rail independiente porque ese rail siempre es absoluto.

**Reproducción:** abrir un documento en Designer; reducir el viewport a 540 px o menos; expandir el inspector si está contraído; en «Panel settings & layout», elegir «Move panel to left side». El rail independiente cambia de lado cuando está contraído, pero al expandir el inspector, el panel aparece al lado derecho del escenario. En el código de `ea760f19` la opción no existe en `4c8c7027`, por lo que este es un defecto de la función nueva del branch, no una regresión de una opción previa.

### P2 · Los nuevos redimensionadores de módulos no se pueden usar con teclado

**Confianza: alta.** El redimensionador de un módulo acoplado usa un `div role="separator"`, pero no incluye `tabIndex`, manejador de teclado ni valores ARIA de tamaño; su cambio de tamaño se implementa con eventos de puntero y doble clic ([PanelModuleCard.tsx](../../../../src/components/designer/PanelModuleCard.tsx#L84)). El asa del diálogo flotante es también un `div` sin rol ni foco de teclado, implementado solo con eventos de puntero ([PanelModuleCard.tsx](../../../../src/components/designer/PanelModuleCard.tsx#L218)). Ambos controles se añaden en este branch.

**Reproducción:** navegar con Tab por un módulo acoplado o flotante. No se puede enfocar el asa ni cambiar el tamaño con teclado; el usuario debe arrastrarla con un puntero. El asa de redimensionado general del panel tiene la misma limitación, aunque no la presento como hallazgo del branch porque ya estaba en el componente anterior.

## Pistas revisadas y descartadas

- **Solapamiento de paneles y menús:** el orden compartido limita los diálogos flotantes a z-index 41–52; el comentario define popovers en 100, lightbox en 60 y herramientas externas en 55 ([panelModules.ts](../../../../src/components/designer/panelModules.ts#L373), popover base en [ui.css](../../../../src/styles/ui.css#L34)). No hallé una colisión interna reproducible en esos valores. La capa de tooltips también queda por encima según el contrato de `panelModules.ts`.
- **Duplicación de ayuda:** `ViewToggles` en el rail controla si se muestra la explicación contextual; `ToolHelpLine` es el texto contextual mostrado en el escenario ([PanelRail.tsx](../../../../src/components/designer/PanelRail.tsx#L210), [ToolHelp.tsx](../../../../src/components/designer/ToolHelp.tsx#L38), [DesignerWorkspace.tsx](../../../../src/components/designer/DesignerWorkspace.tsx#L150)). Son controles y contenido complementarios, no dos copias del mismo control.
- **Rail contra drawer:** el rail independiente se conserva al abrir el drawer; el panel interior no vuelve a renderizar un segundo rail mientras está contraído ([LayersPanel.tsx](../../../../src/components/designer/LayersPanel.tsx#L404)). No encontré duplicación del rail en esa transición.

## Cobertura y límites

Inspeccioné `PanelRail.tsx`, `LayersPanel.tsx`, `PanelModuleCard.tsx`, `DesignerWorkspace.tsx`, `ToolPalette.tsx`, `ToolHelp.tsx`, `panelModules.ts` y `Popover.tsx`; además `right-panel-modular.css`, `node-side.css`, `layers-peek.css`, `designer.css`, `tool-dock.css` y `ui.css`. Consulté los contratos de pruebas en `right-panel-modular.test.ts`, `right-panel-fixes.test.ts`, `layers-peek.test.ts`, `designer-side-toolbox.test.ts` y `node-side-panel.test.ts`; no ejecuté pruebas.

Esas pruebas cubren estructura, estado de módulos, accesibilidad nominal de algunos controles y límites lógicos; las comprobaciones de layout examinadas leen CSS o usan DOM de prueba, no renderizan el Designer a distintos anchos. Este informe no verifica geometría visual en ejecución. La verificación visual queda a cargo de la otra Luna asignada a esa tarea; no inspeccioné ni modifiqué sus capturas o artefactos.

No cambié código fuente ni ejecuté la app, automatización de navegador, proveedores o datos reales. El worktree compartido ya tenía documentación e imágenes de auditoría sin confirmar antes de esta escritura; preservé esos archivos.
