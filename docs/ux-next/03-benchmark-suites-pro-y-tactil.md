# 03 · Benchmark de Suites Profesionales y Ergonomía Táctil, Estilete y PC

> **Propósito:** Destilar por qué **Figma, Photoshop, Inkscape, ibis Paint y Clip Studio Paint** (más referentes no destructivos como **Camera Raw / Affinity Photo** y **DaVinci Resolve / CapCut Pro**) generan devoción o rechazo en **PC (ratón + teclado)**, **Tablet (estilete + gestos)** y **Móvil (una mano)**, traduciéndolo en decisiones accionables para **Open Gen Studio (OGS)**.
>
> **Base interna cruzada:** [propuesta-gui-pintura.md](../propuesta-gui-pintura.md), [propuesta-toolbox-dock.md](../propuesta-toolbox-dock.md), [inkscape-formas.md](../inkscape-formas.md), [investigacion-snapping.md](../investigacion-snapping.md), [0016-dibujo-y-diseno.md](../decisions/0016-dibujo-y-diseno.md), [investigacion-disposicion-interfaz.md](../designer-controles/investigacion-disposicion-interfaz.md), [nodos-modos.md](../designer-controles/nodos-modos.md), [booleanas.md](../designer-controles/booleanas.md), [lienzo-gestos.md](../designer-controles/lienzo-gestos.md) y [080-2026-12-W49-panel-modular-designer.md](../history/080-2026-12-W49-panel-modular-designer.md).

---

## Matriz Comparativa: Qué se Ama vs. Qué se Odia por Dispositivo

| Suite | Lo más amado (retención real) | Lo más odiado (fricción real) | PC | Tablet (Pen) | Móvil (1 mano) |
| :--- | :--- | :--- | :---: | :---: | :---: |
| **Figma (UI3)** | Cero cromo muerto; secciones `+` bajo demanda; sub-barra etiquetada en edición vectorial; conmutación limpia `Design ↔ Dev`. | Barra inferior rígida (choque con Dock del SO); paneles flotantes iniciales que desperdiciaban márgenes (forzó regreso a acoplado). | Sobresaliente | Suficiente | Pobre (visor) |
| **Photoshop** | `Contextual Task Bar` pegada al objeto (Ley de Fitts); `Adjustment Layers` + máscaras; potencia unificada de `Camera Raw`. | Menús heredados de 4 niveles; modales a pantalla completa; barra flotante que se arrastra por error con la palma sin `Pin`. | Sobresaliente | Bueno (iPad/Surface) | Nulo |
| **Inkscape** | Geometría viva (`rx/ry`), nodos `cusp/smooth/symmetric`, snapping puntuado con retardo por velocidad, `Shape Builder` + LPEs. | Pila interminable de diálogos acoplados con scroll vertical; ping-pong visual con `Tool Controls Bar` superior desbordada. | Potente pero árido | Frustrante | Inviable |
| **ibis Paint** | `Quick Sliders` (tamaño/opacidad) siempre visibles; lienzo al 90%; estabilizador + `Force Fade` y reglas de 1 toque; gestos 2/3 dedos. | Ruido promocional en edición gratuita; gestión pesada de proyectos multipágina o tipografía avanzada en escritorio. | Básico | Sobresaliente | **Rey absoluto** |
| **Clip Studio Paint** | Dualidad `Simple Mode ↔ Studio Mode` sobre el mismo motor; `Quick Access` y `Command Bar` personalizables; `Sub View`. | `Studio Mode` en pantallas `< 11"` es un laberinto de iconos minúsculos; `Simple Mode` esconde funciones avanzadas sin puente gradual. | Sobresaliente | **Estándar de oro** | Muy bueno (Simple) |

---

## 1. Disección UX/UI de las 5 Suites de Referencia

### 1.1 Figma (UI3 + Vector Edit Mode + Design/Dev Modes)

Figma conquistó el diseño moderno eliminando el «impuesto visual» de los años 90: al abrir un lienzo, **no muestra controles de propiedades que el objeto aún no posee**.

* **Reducción radical del cromo e inspector aditivo (`+`):**
  * En vez de enseñar formularios vacíos o deshabilitados para Trazo, Efectos, Rejilla o Auto Layout, el inspector derecho muestra cabeceras limpias con un botón **`+`**. Solo al pulsar `+` en `Stroke` o `Effects` nacen el peso, la posición (`Inside / Center / Outside` con vista previa en hover) o el parámetro del efecto.
  * **Escala casual → experto:** el principiante ve 4 bloques legibles; el experto abre variables, restricciones, modos de fusión y `Advanced stroke` (guiones, uniones, perfil de anchura) en un popover secundario (`⋯`) que desaparece al terminar.
* **Barra inferior de herramientas + sub-barra contextual etiquetada (`Vector Edit Mode`):**
  * Al hacer doble clic o pulsar `Enter` sobre una forma o red vectorial, Figma despliega junto a la barra principal una **sub-barra de modo con etiquetas explícitas** (`Move`, `Lasso`, `Paint Bucket`, `Bend`, `Cut / Variable Width`) cerrada con un botón claro de salida (**`Done` / `×`**).
  * El usuario sabe de inmediato que **entró en un micro-mundo modal** (mover vértices, curvar tramos con `Bend`, rellenar intersecciones cerradas con `Paint Bucket`) y cómo salir (`Esc`, `Enter`, `×` o clic en vacío).
* **Modos de rol (`Design Mode ↔ Dev Mode`):**
  * Un único conmutador transforma el inspector derecho (de edición geométrica a tokens, CSS y exportación) sin recargar el documento ni alterar la cámara.
* **Lecciones del rechazo inicial a UI3 (qué debe evitar OGS):**
  1. **Falsos paneles flotantes con rendijas muertas:** UI3 separó al principio los paneles laterales de los bordes dejando márgenes decorativos donde asomaba el lienzo; la pérdida de espacio útil y la distracción periférica forzaron a Figma a restaurar paneles acoplados al borde. *En OGS (`PanelRail`), acoplado significa pegado al borde sin huecos muertos; flotante se reserva a módulos desacoplados explícitamente con `Pin`.*
  2. **Barra inferior inamovible:** clavar la `Toolbelt` abajo chocó con el Dock auto-ocultable del sistema operativo y rompió la memoria muscular de riel izquierdo. *OGS ya acertó en el hito 080 permitiendo `Bottom`, `Left` o `Right` desde el Centro de Control.*

### 1.2 Photoshop (Contextual Task Bar + Camera Raw + Adjustment Layers)

Photoshop arrastra décadas de menús profundos, pero tres piezas suyas marcan la pauta de productividad híbrida en PC y tableta con lápiz:

* **`Contextual Task Bar` (Ley de Fitts directa sobre el lienzo):**
  * Antes, seleccionar un sujeto, invertir selección, enmascarar o ajustar relleno/trazo obligaba a viajar más de 1.000 px hasta menús superiores o paneles laterales.
  * La **Contextual Task Bar** brota junto al cuadro delimitador de la selección con las **5–6 acciones siguientes más probables**:
    * *Sin selección / foto recién abierta:* `Select Subject`, `Remove Background`, `Import Image`.
    * *Con selección de píxeles:* `Generative Fill`, `Create Mask`, `Adjust` (crea capa de ajuste ya enmascarada), `Invert`, `Modify`, `Deselect`.
    * *Con forma o texto:* `Fill`, `Stroke (color + grosor + guion)`, `Duplicate`, `Align`.
  * **Fricción en Tablet/PC y su antídoto (`Pin bar position`):** si la barra salta de coordenada tras cada clic o se arrastra por accidente con la palma, destruye el ritmo. La clave que la vuelve profesional es **`Pin bar position`** (fijarla en un punto o acoplarla a una tira estable).
* **Separación mental entre Composición (`Adjustment Layers`) y Revelado (`Camera Raw Filter`):**
  * En composición multicapa, el color y la luz se editan con **capas de ajuste no destructivas** dotadas de máscara propia y recorte (`Clipping Mask` sangrada sobre una capa), mientras los efectos (`FX`) cuelgan sangrados bajo su capa propietaria.
  * Cuando el fotógrafo requiere **revelado integral** (exposición lineal, altas luces/sombras, balance de blancos, curvas, óptica, grano, LUTs), invoca **`Camera Raw`** como *Smart Filter* no destructivo: todos los controles de revelado conviven con histograma en vivo y comparador `Antes / Después`, sin contaminar las herramientas de dibujo o vector.
  * *Traducción en OGS:* OGS ya posee compositor lineal `Float32` y revelado `RAW/EXR` (`Standard / AgX / ACES`) en `Layer properties`; presentarlo bajo la lente dedicada de **Foto** con histograma vivo y `Split Before/After` multiplica su claridad sin recargar Diseño.

### 1.3 Inkscape: Joyas Geométricas vs. Laberinto de Diálogos

Inkscape alberga uno de los motores vectoriales más exactos de la industria, y su fuente inspiró directamente capacidades centrales de OGS documentadas en [inkscape-formas.md](../inkscape-formas.md) e [investigacion-snapping.md](../investigacion-snapping.md):

* **Las 4 joyas técnicas que los profesionales aman (y OGS ya absorbió o refina):**
  1. **Formas vivas en coordenadas locales:** tiradores en lienzo para radios `Rx/Ry` independientes o simétricos (`Ctrl`), arcos/sectores y polígonos paramétricos que conservan sus asas incluso girados o escalados hasta elegir «Objeto a trayecto».
  2. **Edición directa de curvas y tipos de nodo:** arrastrar cualquier parámetro `t` de un tramo recto o Bézier para curvarlo exactamente bajo el puntero (reparto ponderado `dragWeight` sin mover extremos), inserción exacta de De Casteljau con doble clic y conversión inmediata entre nodos `cusp` (`Shift+C`), `smooth` (`Shift+S`) y `symmetric` (`Shift+Y`).
  3. **Snapping suave sin peleas de ejes:** tolerancia constante en pantalla (`10 px / zoom`), **un único ganador por puntuación normalizada** (distancia de ajuste + distancia al puntero), **retardo por velocidad** (`> 0,02 px/ms` pospone el imán en trazos rápidos evitando tirones) y cotas de **huecos iguales** nativas.
  4. **Booleanas exactas + `Shape Builder`:** fusionar o restar (`Alt`) regiones arrastrando sobre el lienzo y preservando intactas las curvas originales fuera de las intersecciones (`exactRebuild.ts` en OGS).
* **El anti-patrón clásico de Inkscape que provoca abandono (y cómo evitarlo):**
  * **Fragmentación en 3 superficies inconexas:** en Inkscape, la geometría inicial va arriba (`Tool Controls Bar`, truncada tras un `»` en portátiles), el relleno/trazo va en un diálogo derecho (`Fill and Stroke` con 3 sub-pestañas), la alineación en otro diálogo y los modificadores no destructivos (`Live Path Effects`) enterrados en listas buscables de corte ingenieril. Tres diálogos abiertos convierten el panel derecho en un pozo de scroll vertical.
  * **Regla para OGS:** toda la potencia de Inkscape debe gobernarse desde **dos únicos sitios coherentes**: (1) asas directas en el lienzo + tira contextual compacta (`Node · Segment · Face`, `Move / Bend / Cut / Erase / Lasso`, booleanas con `≥ 2` formas) y (2) los módulos `Properties` / `Effects` del inspector modular, cero diálogos sueltos.

### 1.4 ibis Paint: El Rey Indiscutible de Móvil y Tablet Ligera

Mientras las interfaces de escritorio encogidas fracasan en pantallas de 6,1" a 6,7", **ibis Paint** permite ilustrar y maquetar en el metro con una sola mano sin fatiga (ver análisis base en [propuesta-gui-pintura.md](../propuesta-gui-pintura.md)):

* **Lo de cada segundo jamás se esconde (`Quick Sliders` + Undo/Redo + Capa):**
  * Pegados al borde del pulgar viven siempre **dos deslizadores rápidos (Grosor y Opacidad)** con botones `−` / `+` para ajuste fino y bloqueo opcional de tamaño al cambiar de punta.
  * Al alcance inmediato: **Color actual**, **Punta activa**, **Deshacer / Rehacer** (respaldados por toques de 2 y 3 dedos) y el botón de **Capas con miniatura/contador en vivo** que confirma en qué capa pintas sin abrir el panel.
* **Popovers flotantes efímeros sobre un lienzo al 90%:**
  * En móvil no caben columnas acopladas fijas. Tocar Capas, Color o Pincel abre una **tarjeta flotante compacta** sobre el lienzo; en cuanto el lápiz o dedo vuelve a tocar el lienzo para trazar, **el popover se pliega solo** sin obligar a acertar en una `×`.
* **Ayudas de precisión como interruptores de 1 toque (esquina superior):**
  * **Estabilizador (`0–10`) + `Force Fade`:** corrige el deslizamiento sobre cristal en tiempo real (`Real-Time`) o al levantar (`After`), afilando inicio y fin del trazo para simular presión profesional incluso pintando con el dedo.
  * **Reglas geométricas, de simetría/espejo y perspectiva (1–3 puntos):** se activan, colocan con asas amplias y se apagan con un único interruptor superior (`Ruler Off`), nunca tras menús anidados.
* **Qué descartar de ibis Paint:** la sobrecarga promocional de su portada y sus diálogos modales secuenciales al escalar a monitores de escritorio.

### 1.5 Clip Studio Paint: El Puente `Simple Mode ↔ Studio Mode` + `Quick Access`

Clip Studio Paint (CSP) resolvió en tablets (iPad, Galaxy Tab) y teléfonos el dilema central del software creativo: **ser tan despejado como Procreate/ibis Paint al bocetar y tan completo como Photoshop al producir.**

* **`Simple Mode` vs. `Studio Mode` sobre el mismo motor:**
  * **Simple Mode (táctil/inmersivo):** despeja el 80% de paneles acoplados, eleva objetivos táctiles a `≥ 44–48 px`, concentra herramientas en un riel limpio con sliders de tamaño/opacidad laterales y despliega capas como lista flotante limpia, conservando **el 100% del motor de pinceles, mezcla y color**.
  * **Studio Mode (producción experta):** habilita carriles dobles de paneles acoplables/colapsables a iconos (`peek`), `Command Bar` superior configurable y atajos completos.
  * **Mejora obligatoria de OGS frente a CSP:** en CSP algunas capas o marcos creados en `Studio Mode` quedan bloqueados al volver a `Simple Mode`. En OGS, conmutar entre vista **Simple/Compacta** y **Estudio** debe ser **100% presentacional**, sin bloquear ni degradar jamás ningún nodo o capa del documento (coherente con [0016-dibujo-y-diseno.md](../decisions/0016-dibujo-y-diseno.md)).
* **`Quick Access` + `Command Bar` + `Sub View` (velocidad sin teclado):**
  * En tablet con estilete y sin teclado físico, la paleta **`Quick Access`** permite fijar **8–12 órdenes frecuentes del usuario** (*Voltear lienzo, Bloquear alfa, Licuar, Recortar a capa inferior, Invertir selección, Exportar*) a un toque del pulgar.
  * El módulo **`Sub View`** aloja hojas de referencia/modelo con zoom propio y cuentagotas directo al tocar, manteniendo limpio el árbol de capas del documento.

---

## 2. El Puente Transversal hacia Foto, Video y Audio («Personas» sobre un solo Motor)

Expandir OGS desde Diseño/Ilustración hacia **Foto, Video y Audio** enfrenta dos trampas clásicas:
1. **El Monstruo Monolítico:** mostrar pistas de audio, curvas colorimétricas, nodos Bézier y pinceles a la vez (parálisis cognitiva y desperdicio de pantalla).
2. **El Silo Fragmentado:** exportar `arte_final_v4.png` o `mezcla.wav` entre programas sueltos, rompiendo el vínculo no destructivo.

### Arquitectura de «Personas» sobre un Documento / Grafo Único

Unificando el patrón **Personas** de *Affinity (`Designer / Pixel / Photo / Export`)*, las **Páginas** de *DaVinci Resolve (`Cut / Edit / Color / Fairlight`)* y la disposición directa de *CapCut Pro* (inspector derecho contextual + visor central + timeline magnético inferior con `Compound Clips`), OGS articula **Diseño · Foto · Video · Audio** cambiando **solo la lente de herramientas y paneles** sobre el mismo motor:

```mermaid
flowchart TB
    subgraph Invariantes["Núcleo Invariante OGS (Idéntico en las 4 Personas)"]
        TB["TopBar Plana: Sesión · Documento · Selector de Persona · Undo/Redo · Save · Centro Control"]
        STAGE["Escenario Central (Stage WebGPU/Float32): Lienzo / Visor + ZoomPill + Navigator"]
        AGENT["Conversation / Agente + Biblioteca de Activos (Flotante o Acoplable)"]
    end

    subgraph Lente["Lente Adaptativa por Persona (Cero conversión de archivo)"]
        P1["Diseño (Vector + Layout + Pintura)"]
        P2["Foto (Revelado RAW/Float32 + Retoque)"]
        P3["Video (Montaje NLE + Motion + Color)"]
        P4["Audio (Multipista + Voz IA + Mezcla)"]
    end

    TB --> Lente
    Lente --> STAGE
    STAGE --- AGENT
```

### Matriz de Mutación Controlada por Persona

| Superficie UI | **Diseño** (Vector + Pintura) | **Foto** (Revelado + Retoque) | **Video** (Montaje + Motion) | **Audio** (Voz + Mezcla + SFX) |
| :--- | :--- | :--- | :--- | :--- |
| **1. TopBar (Invariante)** | Conmutador `Diseño · Foto · Video · Audio` + `Undo/Redo` + `Save` + `[☰•]`. | Igual + botón rápido `Split Antes/Después (Y)` y aviso de gamut/clipping. | Igual + código de tiempo `TC`, fotogramas y ratio (`16:9`, `9:16`, `1:1`). | Igual + compás/`BPM`/tiempo y medidor maestro `LUFS / True Peak`. |
| **2. Toolbox (Dock/Riel)** | `Puntero`, `Layout`, `Shapes`, `Bezier`, `Brocha`, `Borrar`, `Texto`, `Reglas`. | `Recortar/Enderezar`, `Selección Sujeto/Lazo`, `Corrector/Clonar`, `Máscara Gradiente/Radial`, `Pincel Ajuste`. | `Seleccionar (V)`, `Cuchilla (C)`, `Slip/Trim`, `Texto/Subtítulos`, `Forma/Máscara`, `Transform/Cámara`. | `Seleccionar Rango`, `Dividir Clip`, `Pluma Automatización (Vol/Pan)`, `Limpiar Ruido/Silencio`, `Marcador`. |
| **3. Barra Contextual** | *Sin sel.:* `Size`, `Opacity`, `Color`. *Con sel.:* `Align`, `Booleanas`, `Stroke/Fill`, `Node·Segment·Face`. | `Auto Tone`, `Select Subject`, `Remove BG`, `Invert Mask`, `Inpaint IA`, `Before/After`. | `Split`, `Ripple Delete`, `Speed/Curve`, `Compound Clip (Alt+G)`, `Freeze Frame`, `Auto Captions`. | `Normalize (-14 LUFS)`, `Voice Isolation`, `Fade In/Out`, `Auto Ducking`, `Generar TTS / SFX`. |
| **4. Inspector (`PanelRail`)** | `Layers`, `Properties` (Geometría, Relleno, Trazo), `FX`, `Navigator`, `Sub View`. | `Histogram + Scopes`, `Develop` (`RAW/AgX/ACES`, Luz, Curvas, HSL, Detalle, Óptica), `Layers + Masks`. | `Video/Transform`, `Color/LUTs`, `Speed`, `Audio Clip`, `Keyframes` (contextual al clip elegido, estilo CapCut). | `Channel Strip` (EQ, Compresor, Limiter), `FX Rack` no destructivo, `Transcript` (edición por texto). |
| **5. Franja Inferior** | **Oculta** (`0 px`: 100% de altura para el lienzo). | **Oculta** (o tira colapsable opcional de snapshots/carrete `Filmstrip`). | **Timeline Magnético Multipista**: clips de video, diseños vivos de OGS, capas de ajuste y pistas de audio. | **Ondas + Envolventes + Mixer** en franja inferior (con visor de referencia sincronizado si hay video). |

### 4 Reglas para Compartir Lenguaje Mental sin Pesadez

1. **Vínculo vivo sin exportar/importar:** una composición vectorial o tipográfica creada en **Diseño** entra en **Video** como clip compuesto vivo (`Compound Clip`); corregir un texto o radio `Rx` en **Diseño** actualiza el fotograma en **Video** al instante (como los archivos `.af` nativos dentro de DaVinci Resolve).
2. **Coste visual cero del tiempo cuando trabajas en estático:** mientras el usuario está en **Diseño** o **Foto**, el `Timeline` no se renderiza ni resta altura al lienzo; solo se despliega al pasar a **Video/Audio**.
3. **Gramática única de no-destructividad:** las capas `FX` en **Diseño**, los ajustes tonales/máscaras en **Foto**, los `Adjustment Clips` en **Video** y los insertos en **Audio** comparten idéntica anatomía (interruptor de bypass, mezcla/opacidad, máscara o rango de alcance, presets y un paso limpio de `Undo`).
4. **Degradación elegante a `Simple Mode` en Móvil (`≤ 768 px`):** en pantallas pequeñas, cualquiera de las 4 Personas adopta el patrón móvil probado (visor/lienzo despejado arriba, tira deslizante única de acciones o minilínea de tiempo abajo, y parámetros en hoja inferior `Bottom Sheet` sin tapar el contenido).

---

## 3. Reglas de Oro contra la Frustración en el Lienzo (Checklist Verificable)

Contrato de micro-interacciones obligatorias (verificable en `vitest`, Playwright E2E y pruebas ciegas) para erradicar los fallos que más frustran en suites gráficas y táctiles:

### A. Selección, Grupos y Ciclo de Modos

- [ ] **R1 · Clic simple vs. Doble clic (`Drill-down`) vs. Selección profunda:**
  - Con `Move/Edit`: **1 clic** elige el grupo u objeto raíz; **doble clic** (o `Enter`) baja un nivel (entra al grupo, edita texto en sitio o abre nodos/asas `rx/ry` de la forma); **`Ctrl/Cmd + clic`** (o toggle táctil `Deep Select`) elige directamente el objeto hoja dentro de cualquier grupo.
- [ ] **R2 · Escalera determinista de salida (`Esc` y botón `Done / ×`):**
  - Todo modo especializado (`Node Edit`, `Shape Builder`, `Crop`, `Text Edit`, popover) exhibe una píldora con su nombre y un botón **`Done` / `×`** (`≥ 44×44 px` en táctil).
  - **`Esc`** retrocede exactamente **un nivel** (`Popover → Sub-herramienta como Cut/Bend a Move → Edición de nodos → Selección vacía`), restaurando el foco accesible y **sin ensuciar la pila de `Undo`**.
- [ ] **R3 · Continuidad de contexto al cambiar de herramienta:**
  - Cambiar de herramienta por clic o atajo actualiza de inmediato la barra contextual sin destruir innecesariamente la selección compatible ni provocar saltos de scroll en el inspector.

### B. Feedback en Vivo y Precisión Geométrica

- [ ] **R4 · Previsualización antes de comprometer el clic:**
  - `Brush`, `Eraser` y `Vector Erase` dibujan siempre el **anillo del diámetro real en pantalla** (`radio × zoom`).
  - En vectores (`Move / Bend / Cut` y `Node · Segment · Face`), el vértice, segmento o cara bajo el cursor se **resalta en hover**; en `Shape Builder`, el área candidata se trama antes de pulsar y cambia a resta (`−`) al mantener `Alt`.
- [ ] **R5 · Snapping con retardo por velocidad y válvula de escape (`Alt`):**
  - Tolerancia constante en pantalla (`10 px / zoom`), **retardo por velocidad** (`> 0,02 px/ms` no frena el puntero en viajes largos; engancha tras `150 ms` al reducir velocidad), conectores claros de alineación/espaciado igual y **`Alt` mantenido para mover en libre al instante** (`Ctrl/Cmd` para ver cotas a vecinos).
- [ ] **R6 · Separación anti-solape de tiradores en formas pequeñas:**
  - Cuando el objeto es pequeño en pantalla, los tiradores de esquina (`Rx/Ry`), desenfoque o rotación se apartan automáticamente (`≥ 18–20 px` de pantalla, ver [inkscape-formas.md](../inkscape-formas.md)) para no tapar jamás las asas de escala, usando arrastre relativo sin saltos.
- [ ] **R7 · Lectura numérica viva junto al gesto (`HUD Pill`):**
  - Al arrastrar grosor, opacidad, escala, ángulo, `Rx/Ry` o corte temporal, una píldora flotante muestra la cifra en vivo, desplazada `32 px` encima del punto de contacto en táctil para no quedar oculta bajo el dedo.

### C. Ergonomía Táctil, Estilete y Una Mano

- [ ] **R8 · Controles de cada segundo a `0` menús de distancia:**
  - En pintura/borrado, **Tamaño, Opacidad/Flujo, Color, Cuentagotas rápido y `Undo / Redo`** están siempre visibles a 1 toque directo, sin flechas de desbordamiento.
- [ ] **R9 · Gestos estándar de 2/3 dedos y rotación segura del papel:**
  - En táctil: **toque de 2 dedos = `Undo`** (mantener = ráfaga), **toque de 3 dedos = `Redo`**, **pellizco de 2 dedos = `Pan + Zoom + Rotate` fluido**, y acción `Reset orientation` en `ZoomPill` que devuelve el ángulo a `0°` **conservando intacto el zoom manual**. Con lápiz activo (`pointerType === 'pen'`), opción de *Rechazo de palma / Solo lápiz traza*.
- [ ] **R10 · Botón Modificador Táctil + `Quick Access` personalizable:**
  - En tablet/móvil sin teclado, una pastilla flotante movible ofrece `Shift` / `Alt` táctiles y una tira `Quick Access` (6–10 ranuras al estilo Clip Studio) acerca las acciones favoritas del usuario al pulgar.
- [ ] **R11 · Popovers efímeros al trazar vs. Fijación explícita (`Pin`):**
  - En modo móvil/compacto, abrir `Capas`, `Color` o `Pincel` y tocar el lienzo para dibujar **cierra solo el popover** para devolver el 90% de pantalla al arte, salvo que el usuario pulse su chincheta **`Pin`** (consistente con `PanelModuleCard` y `Conversation` del hito 080).

### D. Cero Bloqueos Mudos y Estabilidad Espacial

- [ ] **R12 · Prohibido fallar en silencio sobre capas incompatibles:**
  - Trazar sobre una capa oculta, bloqueada, vectorial o con trazos editables en modo Dibujo **nunca ignora el gesto en silencio**: explica la causa en una línea y ofrece solución de 1 toque (`Unlock`, `New raster layer`, `Flatten and paint`, extendiendo `DrawingChoice` de [0016-dibujo-y-diseno.md](../decisions/0016-dibujo-y-diseno.md)).
- [ ] **R13 · Firmeza geométrica de la interfaz:**
  - Alternar pestañas internas no cambia el alto/posición de una tarjeta bajo el cursor, los tooltips se suprimen sobre popovers abiertos (`[aria-expanded="true"]`), y redimensionar la ventana aplica `clamp` solo en render sin sobrescribir la posición guardada de los paneles flotantes.
