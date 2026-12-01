# Verificación visual de Luna en sandbox

Fecha: 2026-12-01  
Rama: `task/right-panel-modular`  
Commit observado: `ea760f19` (`fix(designer): open Conversation/Create instead of switching designerDock to prompt`)

## Alcance y entorno

Se abrió únicamente `npm run dev:sandbox` en este worktree, con el perfil aislado `agent-browser --session luna_visual` (primera pasada) y `luna_report` (segunda pasada), en `http://127.0.0.1:5183`. El puerto estaba libre antes de ambas ejecuciones. La app mostró el documento de sandbox existente “Moodboard 1” con “Layer 1”; no se seleccionaron ni importaron archivos, no se invocaron proveedores, y no se cambió contenido del diseño. El directorio `.sandbox/data` ya existía. No se modificó código ni se ejecutaron tests.

## Hallazgo: Control center inferior queda bajo el inspector izquierdo

En una observación inicial a 1280×639, con el inspector a la derecha, el botón **Control center** de la barra inferior está visible junto al `+` del rail izquierdo. Abrí **Panel settings & layout → Move panel to left side** y repetí la inspección a 800×600.

En 800×600, el botón inferior **Control center** ocupa aproximadamente `x=326..362, y=527..563`; el inspector izquierdo se extiende hasta aproximadamente `x=386`. Una consulta DOM de solo lectura con `elementFromPoint(344,545)` devolvió el `FIELDSET.layer-properties.form-stack`, así que esa zona no llega al control inferior: el inspector la cubre. El botón `+` separado del rail izquierdo sigue visible. Esto corrobora una pérdida de acceso al Control center inferior en esa combinación de posición y tamaño; no demuestra que el `+` del rail haya perdido su función.

- [Inspector a la derecha, 800×600](../capturas/inspector-derecho.webp)
- [Inspector a la izquierda, 800×600](../capturas/inspector-izquierdo.webp)

Ambos WebP guardados se comprobaron con `file` y miden 800×600. La PNG de seguimiento es byte idéntica a la PNG de la primera pasada con el inspector a la izquierda; su SHA-256 es `a125d93f3da08f7e69e620e62b3db6186c7f5caa3f06e7504ec281daddc73a1d`. Por ello, el WebP izquierdo ya existente representa ambas capturas iguales.

## Controles visibles y pruebas que faltan

En la segunda pasada a 800×600, el `+` del rail izquierdo, el menú global de puntos suspensivos arriba a la derecha y el indicador de zoom `5%` permanecieron visibles con el inspector a la izquierda. No probé funcionalmente el menú global ni los controles de zoom. En el menú **Attach** observé las opciones **Attach images** y **Upload image to the design**; no seleccioné un archivo y no verifiqué la importación. El botón **Conversation** aparecía en el snapshot; los intentos de activarlo con referencias semánticas y por coordenadas no produjeron un panel visible. No puedo confirmar que la acción recibiera el clic, así que no doy por verificado el flujo **Add reference / Use as prompt**, ni si texto o referencias se conservan al entrar en Conversation. Tampoco probé generación o proveedor.

## Estado observado y limpieza

La etiqueta **Save error · Disk copy pending** ya estaba presente al cargar el sandbox. No determiné su causa y no la atribuyo a esta rama ni a la inspección. En ambas pasadas devolví el inspector a la derecha y detuve mi propio proceso `dev:sandbox`.

En la primera pasada ejecuté por error `agent-browser close --all`; además de mi sesión, el CLI informó que cerró las sesiones `default` y `color-fix-e2e`. No intenté reabrirlas ni inspeccionarlas. En la segunda pasada cerré únicamente mi sesión propia y nombrada `luna_report`.
