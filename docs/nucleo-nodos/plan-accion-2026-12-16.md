# Plan de acción y diagnóstico nodal (2026-12-16)

Base: `main` (`6c70deb1`, hito `091`). Reúne la auditoría práctica desde `065` (SQLite) y `068` ([ADR 0030](../decisions/0030-nucleo-de-comandos.md), [ADR 0031](../decisions/0031-nucleo-de-nodos.md)), las mediciones de los Spikes 1–2 (`spike/note-baseline`, descartado tras guardar [spike-note-6860b60e.patch](spike-note-6860b60e.patch)) y las revisiones independientes de Claude Sonnet 5.5 y Claude Opus 5.5.

## Visión fijada (sin reescribir contratos existentes)

- **Modelo:** `Spaces` (mesas de trabajo), `Library` (almacén único), `Elements / Assets` (todo lo creado o importado) e interfaz `In / Out` (comandos). Cada `Space`, `Library` y `Element/Asset` es un nodo con inicio, fin, entradas y salidas declaradas y dinámicas; el agente escribe y despacha en ráfagas (`run_commands { seq }`).
- **Documentos rectores vigentes:** no se añade arquitectura paralela. Se ejecutan [propuesta-contratos-puertos](../propuesta-contratos-puertos.md), [diseno-subnet](diseno-subnet.md), [ADR 0030](../decisions/0030-nucleo-de-comandos.md) y [ADR 0031](../decisions/0031-nucleo-de-nodos.md).

## Diagnóstico medido (Spikes 1–2)

| Medición | Spike 1 (`note`, baseline) | Spike 2A (`6860b60e`) | Spike 2B (`tag`, 2.º nodo) |
|---|---|---|---|
| Archivos totales | 13 (`+138 / -25`) | 12 (`+148 / -62`) | 3 (`+132 / -9`) |
| Archivos existentes tocados *(sin `docs/map.md`)* | **10** | 12 | **0** |
| `check-all` / tests | 22/22 · 38/38 | 22/22 | 22/22 · 55/55 |

- **Los 10 archivos existentes del Spike 1** (lista real de acoples actuales): `src/engine/flow/commands.ts`, `graph.ts`, `graph-layout.ts`, `actions.ts`, `graphView.ts`, `run.ts`, `src/components/node/nodeUi.ts`, `nodes.tsx`, `CanvasNavigation.tsx` y `tests/nodecore-core.test.ts` (más `docs/map.md` regenerado).
- **Cautela (Opus):** las flags `capabilities: { textSource, passiveCard }` y el mapa cerrado `UI_ICON` de [spike-note-6860b60e.patch](spike-note-6860b60e.patch) solo trasladan el `switch` para nodos pasivos de texto y se salen del punto 1 de [ADR 0031](../decisions/0031-nucleo-de-nodos.md). El patch se conserva solo como referencia (`ExtraNodeKinds`, `dataSchema`); **no** se fusiona tal cual.
- **Métrica descartada:** el conteo global de `kind ===` mezcla tipo de medio (`image`/`video`/`audio`/`model3d`) con tipo de nodo y no mide extensibilidad nodal.

## Plan de acción (3 frentes)

### Frente 1 — Cerrar la Parte 2 de [propuesta-contratos-puertos](../propuesta-contratos-puertos.md)
*Requisito previo directo para [diseno-subnet](diseno-subnet.md). No se abre `diseno-subnet` hasta cerrar este frente en `main`.*

Orden interno obligatorio:
1. **`library.in` y `designer.doc.in` con idempotencia (error conocido 5):**
   - **Conectar ≠ ejecutar** (ADR 0031 punto 5): la prueba es *«al ejecutar, `Library.out → Designer.doc.in` añade +1 capa con 1 paso de Undo»*, nunca al cablear.
   - **Idempotencia:** la capa o sujeto creado por un cable queda ligado a ese cable / id de ejecución; re-ejecutar **reemplaza** esa capa/sujeto, y editar el origen lo marca *stale* sin regenerarlo solo.
   - **Cero ramas nuevas por tipo:** `doc.in` y `library.in` llaman a los comandos existentes (`designer.layer.*`, `library.subject.save`) vía ADR 0031 punto 6, sin añadir `type === 'designer.doc'` ni switches nuevos en `flow/`, `executor.ts` o `nodes/spec.ts` (`grep` antes/después = `+0`).
2. **`library.out` y `space.in` / `space.out`:** assets por id estable (Q3; copiar es acción explícita).
3. **Versión del esquema de puertos (error conocido 6):** añadir versión explícita a `SYSTEM_NODE_TYPES` y marcar no idempotentes a `chat` / `agent` / `library.in`.
4. **`designer.doc.out` (al final del frente):** paso asíncrono en `executor.ts` para render real del doc, con revisión adversarial dedicada por tocar la ruta que protege dinero y recuperación.

### Frente 2 (en paralelo) — Migración de `data/` a SQLite (`P3`)
- Independiente del Frente 1 (no comparten archivos).
- **Reglas de seguridad:** autorización explícita del usuario, backup verificado y ensayo previo completo en `.sandbox/data`.
- Medir **línea base real de hoy** (latencia de edición pequeña) antes de validar la meta (~30 ms).
- **No borrar `store-v2` en la misma pasada:** dejarlo como importador de solo lectura durante una versión para poder volver atrás, y retirarlo después.

### Frente 3 — Desacoplar `nodecore` sobre la lista real de 10 archivos
- Usar la lista exacta del Spike 1 (`flow/` + `components/node/` + `tests/nodecore-core.test.ts`), respetando [ADR 0031](../decisions/0031-nucleo-de-nodos.md) punto 1 (descriptor + vista por `glob` + `evaluate`/`ports`, sin flags cerradas `capabilities`).
- Validarlo con un **nodo real no pasivo** útil para el Frente 1 (p. ej. transformador de imagen o texto entre `Library` y `Designer`), no con un nodo de juguete.

## Cómo medir progreso y beneficios reales

1. **`Spaces / Library / Assets / In-Out` real:** al ejecutar `Library.out → proceso → Designer.doc.in` (+1 capa, 1 Undo) `→ Designer.doc.out → Library.in` funciona sin copias manuales ni puentes ad-hoc, y editar el origen marca *stale* al consumidor.
2. **Simplificación real al extender:** el **1.er** nodo de una clase nueva (*pasivo*, *transformador con entrada*, *generador*) puede tocar archivos para abrir la vía; el **2.º** nodo de esa misma clase debe mostrar **`0` archivos existentes modificados** en `git diff --stat` (salvo `docs/map.md`).
3. **Agente y UI por la misma vía (ráfagas):** la deuda en `scripts/commands-debt/` baja hacia `0` (~38 hoy, 17 en Studio) y un flujo multi-paso corre en **1 ráfaga `run_commands { seq }`** con 1 Undo e igual resultado que a clics.
4. **Menos fricción en persistencia:** `data/` corre en SQLite con mejora verificada contra la línea base actual y nuevos campos tocan 1 solo almacén.
5. **Prueba visible en sandbox:** recorrido automatizado (Hydrogen) + verificación visual directa del usuario en `npm run dev:sandbox` al cerrar el Frente 1.

### Termómetro al cerrar cada rama (4 preguntas)
1. ¿El agente ya puede hacer esto en 1 ráfaga sin glue code nuevo?
2. ¿La próxima pieza parecida entrará tocando `0` archivos existentes?
3. ¿Eliminamos fricción vieja (espejo, `switch`, store duplicado) o solo apilamos otra capa?
4. ¿Lo vio el usuario funcionando en sandbox?

*Regla de corte:* si en dos entregas seguidas sale «no» en la 2 o la 3, parar y ajustar en horas antes de abrir el siguiente frente.
