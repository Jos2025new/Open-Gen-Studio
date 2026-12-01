# Auditoría UI y UX de Designer — 2026-12-01

Se revisó `task/right-panel-modular` en `ea760f19` frente a `main` en `4c8c7027`. El hallazgo 1 se reprodujo en el navegador. El ajuste de la vista rotada (7) se comprobó ejecutando las funciones de la rama. Los demás se verificaron por lectura de código. Las líneas corresponden a ese commit.

La segunda pasada amplió la revisión al inspector modular, la cámara, la navegación por teclado y el envío de Conversation. Hay tres reportes con alcance, evidencia y límites. [Luna, layout](reportes/luna-layout.md) · [Luna, sandbox](reportes/luna-sandbox.md) · [Revisión independiente](reportes/revision-independiente.md)

## 1. El inspector tapa la barra inferior a 800 × 600

Con un documento abierto y la barra en **Bottom**, abre **Panel settings & layout → Move panel to left side**. El inspector cubre el **+ Control center** de la barra inferior y parte del inicio de la barra. El **+** de la barra general sigue visible y abre otro control.

En el sandbox, el botón inferior ocupaba x=326–362 e y=527–563. La consulta `document.elementFromPoint(344, 545)` devolvió `FIELDSET.layer-properties.form-stack` de Properties. El inspector recibe el clic en el centro del botón.

- [Antes, inspector a la derecha](capturas/inspector-derecho.webp)
- [Después, inspector sobre la barra](capturas/inspector-izquierdo.webp)

El inspector expandido se posiciona sobre el lienzo y tiene un orden de apilamiento superior al de la barra. Cambiarlo de lado modifica su anclaje y la barra conserva un cálculo de ancho y posición que permite el solapamiento. [Inspector fijo, línea 11](../../../src/styles/layers-peek.css#L11) · [Anclaje izquierdo, línea 652](../../../src/styles/right-panel-modular.css#L652) · [Barra inferior, línea 194](../../../src/styles/tool-dock.css#L194)

## 2. Conversation puede enviar referencias invisibles y borrar el borrador de Create

Conversation mantiene texto por sesión en `useDesignerChatUi` y muestra un campo de texto sin previsualización de adjuntos. Create lee texto y adjuntos del compositor global. **Add as reference** o adjuntar un archivo en modo Agent escribe en el compositor global y dirige el foco o la apertura a Conversation. Al enviar allí, `sendAgentMessage(text, {})` hereda los adjuntos globales. Cuando registra el mensaje, vacía tanto el texto global como los adjuntos globales. [Campos y envío, líneas 82–133](../../../src/components/node/NodeSide.tsx#L82) · [Adjuntar referencia, línea 86](../../../src/engine/assetActions.ts#L86) · [Adjuntar archivos, línea 187](../../../src/engine/assetActions.ts#L187) · [Registro del envío, líneas 65–82](../../../src/engine/agent/conversation.ts#L65)

**Use as prompt** también escribe en el compositor global y pide foco. En Designer con modo Agent, el foco abre Conversation, cuyo campo muestra su propio borrador. El aviso confirma la acción aunque el texto nuevo quede fuera del campo que el usuario ve. [Acción, líneas 14–18](../../../src/components/assets/TextResult.tsx#L14) · [Foco, líneas 249–257](../../../src/components/composer/Composer.tsx#L249)

Comprobación para otro agente. Con modo Agent activo, usar **Use as prompt** desde un resultado de texto y comprobar el contenido de Conversation. Probar también el envío con un adjunto y un borrador de Create preexistentes en un test con transporte simulado. Verificar los adjuntos del mensaje y qué borrador se conserva.

## 3. Mover la barra lateral elimina acciones

En **Toolbar position → Left** o **Right**, el compositor devuelve los avisos y el selector de archivos oculto. Ese retorno omite el **+ Control center** y la barra lateral no lo monta. Se pierden desde la barra las entradas **Upload image to the design**, adjuntos recientes de Library y acceso rápido a sesiones. [Retorno lateral, línea 416](../../../src/components/composer/Composer.tsx#L416) · [Barra lateral, línea 107](../../../src/components/designer/ToolPalette.tsx#L107) · [Entradas del menú, líneas 42–55](../../../src/components/composer/ComposerOptions.tsx#L42)

Comprobación para otro agente. Comparar las acciones disponibles al mover la misma barra por **Bottom**, **Left** y **Right**, con un documento abierto.

## 4. La barra y el inspector izquierdos compiten por el borde

Es una combinación distinta del hallazgo 1. La barra izquierda se ancla a `1rem` con `z-index: 10`. El inspector izquierdo y su riel se anclan a `0.375rem`. A partir de 541 px, el inspector fijo es absoluto con `z-index: 30`. La barra derecha tiene reglas de separación respecto al inspector. La barra izquierda carece de una regla equivalente. [Barra, líneas 144–147](../../../src/styles/tool-dock.css#L144) · [Riel e inspector izquierdos, líneas 647–659](../../../src/styles/right-panel-modular.css#L647) · [Inspector fijo, línea 11](../../../src/styles/layers-peek.css#L11)

A 540 px o menos, el inspector expandido queda como hijo en el flujo del Designer, después del lienzo. La regla de lado izquierdo solo lo desplaza con `left` y el contenedor permite que baje de fila. El menú puede indicar izquierda y el panel aparecer debajo del lienzo. [Layout estrecho, líneas 3–5](../../../src/styles/designer.css#L3) · [Orden de montaje, líneas 151–156](../../../src/components/designer/DesignerWorkspace.tsx#L151)

Comprobación para otro agente. Colocar barra e inspector a la izquierda y probar con el inspector abierto y colapsado. Repetir a 540 y 541 px y verificar los destinos de clic.

## 5. El inspector duplica editores y muestra dos selecciones

Properties y Transform montan `LayerGeometry`. Properties y Effects pueden montar `FxEditor` para la misma capa. Si la capa activa no es FX, Effects toma el último FX del documento, lo marca en su propia lista y abre su editor. Layers continúa marcando la capa normal. La UI permite editar un efecto distinto de la capa seleccionada en el lienzo. [Properties, líneas 24–32](../../../src/components/designer/PropertiesModule.tsx#L24) · [Transform, líneas 59–76](../../../src/components/designer/PanelExtraModules.tsx#L59) · [Effects, líneas 126–169](../../../src/components/designer/PanelExtraModules.tsx#L126)

Comprobación para otro agente. Crear dos capas FX y una raster, abrir Effects y Properties a la vez, luego seleccionar la raster. Comparar qué capa marca cada módulo y cuál modifica el editor.

## 6. El menú de zoom vuelve a marcar Fit page al cambiar de posición

La posición **Top bar** o **Corner** monta `ZoomPill` en dos ramas distintas. Al montarse, el componente inicializa `fitMode` en `page` y registra el zoom existente como referencia para ese modo. Mover el control tras elegir 200 % o **Fit width** puede marcar **Fit page** sin ajustar el lienzo. [Ubicaciones, líneas 119–152](../../../src/components/designer/DesignerWorkspace.tsx#L119) · [Estado local, líneas 53–91](../../../src/components/designer/ZoomPill.tsx#L53)

Comprobación para otro agente. Elegir 200 %, mover el control de la barra superior a la esquina desde el menú superior y comprobar el porcentaje y la opción marcada. Repetir con **Fit width**.

## 7. Fit page y Fit width pueden desbordar la vista rotada

Ambos comandos conservan la rotación, pero calculan su escala con el ancho y la altura sin rotar. El lienzo aplica después la rotación al contenido. [Enlace de comandos, líneas 151–153 y 188–190](../../../src/components/designer/stageState.ts#L151) · [Cálculo, líneas 8–27](../../../src/components/designer/fitView.ts#L8) · [Transformación visual, líneas 143–147](../../../src/components/designer/Stage.tsx#L143)

Ejecuté las funciones de la rama en Node 22 con una vista de 1200 × 700 y el inspector colapsado (`--layers-w: 0px`). Para un documento de 1600 × 400, **Fit page** devuelve 66 % y el documento rotado 90° ocupa 1056 px de alto. Para un documento de 400 × 1600, **Fit width** devuelve 264 % y el documento rotado 90° ocupa 4224 px de ancho. Es una comprobación numérica de las funciones. Falta repetir el gesto en el navegador.

Comprobación para otro agente. Con el inspector colapsado, gira un documento panorámico 90° y elige **Fit page** desde el selector de zoom. Repite con un documento vertical y **Fit width**.

## 8. Show rulers & guides puede dejar una regla habilitada e invisible

Navigator escribe ambos ajustes y anuncia **Show rulers & guides**. Con una rotación o un reflejo activo, Stage omite las reglas, aunque Document → Guides muestra **Show rulers** marcado. En una vista sin transformar, si solo uno de los dos ajustes está activo, Navigator muestra **Show** y el clic enciende ambos. El estado de ese botón representa la combinación de dos preferencias y cambia de criterio con la cámara. [Navigator, líneas 151 y 185–193](../../../src/components/designer/NavigatorModule.tsx#L151) · [Visibilidad en Stage, línea 213](../../../src/components/designer/Stage.tsx#L213) · [Ajustes, líneas 29–30](../../../src/components/designer/GuidesCard.tsx#L29)

Comprobación para otro agente. Con una guía ya creada, gira la vista, activa **Show rulers & guides** y abre Document → Guides. Compara los interruptores con lo que se dibuja.

## 9. Reset orientation cambia también el encuadre según dónde se pulse

**Reset orientation** en el menú de zoom ejecuta `resetCamera` y luego `fit`; cambia el porcentaje y la posición si se estaba viendo un detalle. El indicador de ángulo en Navigator solo ejecuta `resetCamera`, que conserva esos valores. Navigator tiene un tercer control cuya etiqueta sí anuncia explícitamente **Reset view orientation & fit**. [Menú de zoom, líneas 189–199](../../../src/components/designer/ZoomPill.tsx#L189) · [Botón e indicador de Navigator, líneas 195–232](../../../src/components/designer/NavigatorModule.tsx#L195) · [Efecto del comando, líneas 188–193](../../../src/components/designer/stageState.ts#L188)

Comprobación para otro agente. Gira la vista y haz zoom manual. Compara el porcentaje y el encuadre al restablecer desde el menú de zoom y desde el indicador de ángulo.

## 10. Los módulos del inspector solo se pueden redimensionar con el puntero

El separador del módulo acoplado lleva `role="separator"`, pero carece de foco y manejador de teclado. El asa del diálogo flotante también escucha solo al puntero. Al recorrer el inspector con Tab se puede acceder a sus botones, pero no a esas asas. Los dos controles se añadieron en la rama. El redimensionador general ya tenía una limitación similar en la base. [Módulo acoplado, líneas 84–111](../../../src/components/designer/PanelModuleCard.tsx#L84) · [Módulo flotante, líneas 218–247](../../../src/components/designer/PanelModuleCard.tsx#L218) · [Revisión de layout](reportes/luna-layout.md)

## 11. Conversation borra su borrador local aunque el motor rechace el envío

El campo comprueba texto y actividad. Al pulsar enviar, borra su borrador antes de llamar al motor. Si la pestaña no tiene el bloqueo de escritura o hay una solicitud para transferirlo, el motor retorna antes de registrar el mensaje. El texto se pierde sin aparecer en el historial. Es un caso distinto del hallazgo 2, que afecta al borrador compartido al registrar un envío. [Campo local, líneas 116–132](../../../src/components/node/NodeSide.tsx#L116) · [Retorno antes de registrar, líneas 38–46](../../../src/engine/agent/conversation.ts#L38) · [Condición de envío, líneas 5–11](../../../src/engine/agent/sendGate.ts#L5) · [Revisión independiente](reportes/revision-independiente.md)

Comprobación para otro agente. En una prueba con bloqueo de escritura simulado, escribir un borrador local en Conversation, hacer que el motor no pueda iniciar trabajo y pulsar enviar. Comprobar si el historial recibe algo y si el campo conserva el texto.

## Verificación y límites

Se ejecutó `vitest run` con [right-panel-fixes](../../../tests/right-panel-fixes.test.ts), [right-panel-modular](../../../tests/right-panel-modular.test.ts), [attach-files-dock](../../../tests/attach-files-dock.test.ts), [composer-control-center](../../../tests/composer-control-center.test.ts) y [node-side-panel](../../../tests/node-side-panel.test.ts). Pasaron 38 pruebas en cinco archivos. El test de adjuntos verifica que se guarda una referencia y se emite el evento de apertura. Quedan fuera su visibilidad y el contenido del envío.

En la segunda pasada, otras 52 pruebas pasaron en siete archivos. [Coordenadas](../../../tests/view-coordinates.test.ts) · [Snap](../../../tests/snap-session.test.ts) · [Tiradores](../../../tests/shape-handles.test.ts) · [Inventario](../../../tests/designer-inventory.test.ts) · [Barra lateral](../../../tests/designer-side-toolbox.test.ts) · [Inspector](../../../tests/layers-peek.test.ts) · [Herramientas](../../../tests/toolbox-dock.test.ts).

La revisión independiente leyó el código de los seis hallazgos iniciales y los añadidos, examinó las dos capturas y repitió el cálculo del ajuste con rotación. Precisó que a 540 px o menos el inspector expandido queda debajo del lienzo. En la segunda pasada visual se confirmó la presencia del **+** de la barra general, los puntos suspensivos y el porcentaje de zoom a 800 × 600. Quedaron sin reproducir en el navegador el cambio de posición del zoom, la pérdida de acciones al mover la barra y el envío de Conversation.

Se usó el sandbox local, sin generar con proveedores. Las capturas son copias WebP de los PNG del sandbox a 800 × 600. El sandbox mostró un aviso de guardado pendiente cuya causa quedó fuera de la auditoría. Se devolvió el inspector a su posición inicial y se detuvo el sandbox. Durante el cierre se ejecutó por error `agent-browser close --all`, que cerró también las sesiones `default` y `color-fix-e2e`. La auditoría no modificó código.
