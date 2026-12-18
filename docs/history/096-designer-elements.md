# 096 · Designer: herramienta `Elements`, colecciones vectoriales e importación SVG/JSON (2026-12-18)

Evidencia de la sesión del 2026-12-18. Base: `main` `008114a5`. Rama de trabajo: `task/elements`.

## 1. Motor (`src/engine/design/elementPacks.ts`, `docType.ts`, `libraryTypes.ts`)

- **Tipos y persistencia en documento:** `DesignDoc.elementPacks?: ElementCollection[]` con `ElementItem { id, name, shapes, viewBox? }` y `ElementCollection { id, name, items }`.
- **Aislamiento en Library (`libraryTypes.ts`):** `template?: boolean | 'guides' | 'grid' | 'layout' | 'elements'`; `templatesOf()` (`libraryTemplate.ts`) mantiene su filtro estricto `=== true` para no mezclar colecciones con plantillas de documento.
- **Catálogo integrado:**
  - `BASIC_SHAPES` (12 formas geométricas): `Rectangle`, `Rounded`, `Circle`, `Triangle`, `Diamond`, `Pentagon`, `Hexagon`, `Star`, `Line`, `Arrow`, `Pill`, `Heart`.
  - `DECORATIVE_ELEMENTS` (6 elementos vectoriales editables): `Picture frame`, `Ribbon`, `Sparkles`, `Badge`, `Speech bubble`, `Divider`.
- **Operaciones:** `insertElementItem` (inserta centrado en la página activa escalado al ~28 % del lado menor en 1 paso de deshacer y selecciona las formas), `createElementCollection`, `deleteElementCollection`, `addSelectedToCollection` (captura y normaliza la selección vectorial), `removeItemFromCollection`, `importElementPack` (`.svg` vía `sanitizeSvg` + `walkSvg` y `.json` con límites de tamaño/ítems/formas y validación estricta de tipos y números finitos), y persistencia en Library (`elementSetsOf`, `saveElementCollectionToLibrary` con `addDoc(..., { select: false })` para no cerrar la tarjeta activa, `loadElementCollectionFromLibrary`, `importLibraryCollectionToDoc`, `removeElementCollectionFromLibrary`).

## 2. Toolbox y UI (`ElementsCard.tsx`, `ElementsCard.css`, `ToolDock.tsx`, `toolboxModel.ts`, `designer-mobile-dock.css`)

- **Botón `Elements` en `TOOLBOX`:** ubicado tras `Text` (acceso directo en 1 clic tanto en desktop como en móvil `390px`).
- **Selector visual (`ElementsCard`):** 3 pestañas (`Shapes | Collections | + More`), miniaturas SVG proporcionales, captura desde lienzo (`+ Add selected`), guardado/carga en Library, borrado contextual inline sin `window.confirm()`, y creación/importación `.svg`/`.json` desde `+ More`.
- **Ergonomía y limpieza visual:** oculta `.tool-dock-strip` y `.tool-dock-grip` mientras `Elements` está abierto; tarjeta desktop compacta (`19.5rem × 13.25rem`, 4 columnas, 2 filas visibles) y fondo translúcido de alta opacidad (`97% --surface` + `backdrop-filter: blur(1.25rem)`). Alineación móvil `390px` sin desbordamiento horizontal.

## 3. Auditoría adversarial (Gemini Helium) y verificación

- Correcciones aplicadas tras auditoría #86: `addDoc(..., { select: false })` en `saveElementCollectionToLibrary`, endurecimiento de `sanitizeJsonItem` / `importElementPack` (whitelist de tipos, `Number.isFinite`, límites `2 MB` / `128` ítems / `256` formas, protección frente a `__proto__`), manejo de errores en lectura de archivo, y visibilidad de borrado por ítem en pantallas táctiles (`@media (pointer: coarse)`).
- Verificación final: `node scripts/map.mjs --write`, `node scripts/check-all.mjs` (22/22 PASS) y suite completa `vitest run` (`tests/element-packs.test.ts` + suite completa).
