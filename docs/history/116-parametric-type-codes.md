# 116 — Parametric Type Studio, QR & Barcode Studio y hub Tools (2026-12-29)

Entrega de los estudios paramétricos en **Designer** siguiendo el flujo `Attach · Draw · Design · Derive » Generate`, unificados junto a **AI Tools** en el hub lateral **Tools** con píldoras (`All | AI Tools | Type Studio | QR & Barcode`) y acordeones plegables.

## Qué se añadió
- **Parametric QR & Barcode Studio** (`src/engine/design/codes/`, `CodeStudioModal.tsx`):
  - **QR ISO/IEC 18004** (v1–v40, ECC `L/M/Q/H`, máscaras con penalización ISO, plantillas guiadas URL/Text/Wi-Fi/vCard/Email/GS1 Digital Link Sunrise 2027, estilos `square/rounded/dots/diamond`, finders, logo central raster en exportación SVG con validación estricta).
  - **Códigos de barras 1D** (`Code 128`, `EAN-13`, `UPC-A` con extensión 5X ISO 15420, `Code 39`, `ITF-14` con barras portadoras) + auditoría heurística de contraste, zona muda y ancho mínimo de barra (`modW`).
  - **Ida y vuelta y re-edición:** `VectorLayer.codeSpec` en `Properties` (`Edit parameters` → `Update Layer` / `Insert as New`), sincronización atómica con `TextLayer` vinculada (`openHistoryGroup(..., { join: true })`), protección de capas bloqueadas (`layer.locked` y etiqueta bloqueada), clonado seguro sin compartir `textLayerId`, importación externa (`data-ogs-code`, `BarcodeDetector.getSupportedFormats()`, escáner 1D puro en TS) y chunking de paths (`<= 18 000` chars) en canvas y SVG para evitar rasterización por longitud (`MAX_PATH_LENGTH = 20 000`) y conservar todos los paths QR como vectores editables al reimportar.
- **Parametric Type Studio** (`src/engine/design/fonts/`, `FontStudioModal.tsx`, `TypePanelModule.tsx`, `GlyphCanvasEditor.tsx`, `typeStudioStore.ts`):
  - Alfabeto de esqueletos paramétricos + editor a mano alzada (`getScreenCTM().inverse()`), vectorización de imágenes a glifos (`imageToGlyphs.ts`), importación de `.ttf/.otf` (`U+0020–U+024F` + `€`) y compilación a `.otf` real vía `opentype.js` + `clipper2-ts`.
  - 8 ejes globales (`weight`, `width`, `slant`, `xHeight`, `contrast`, `roundness`, `serifSize`, `tracking`) + `monospace` y `opticalOvershoot`, estado compartido entre el panel lateral y el modal vía `useTypeStudioStore`, instalación directa en sesión/Library (con deduplicación `withFonts`).
- **Hub lateral `Tools` (`SpecializedToolsModule.tsx`):** unifica `AI Tools`, `Type Studio` y `QR & Barcode` reutilizando el slot `ai` del Panel Rail, manteniendo las secciones montadas para preservar borradores y deep-links `inspectorBus` (`aiOp`), y omitiendo `buildSpecimenSvg` cuando Type Studio está oculto.
- **Comandos de agente (`.strict()`):** `designer.code.insert_qr`, `designer.code.insert_barcode` y `designer.font.create_parametric`.

## Verificación
- `npm run map` y `npm run check`: **22/22 PASS** (`tsc`, `sizes`, `css-units`, `map`, `dead-exports`, `safeguards`).
- Suite completa `npm test` (974 archivos / 7 004 tests): **968/969 activos PASS** en la corrida global; único fallo detectado (`Sparkles` en `SpecializedToolsModule.tsx` por `tests/adversarial-studio-icons-sidebar.test.tsx`), sustituido por `Wrench` y re-verificado **15/15 PASS** (`adversarial-studio-icons-sidebar.test.tsx` + `type-panel-module.test.tsx`).
- Batería específica (`parametric-codes`, `parametric-fonts`, `adversarial-parametric-type-codes`, `type-panel-module`, `adversarial-packs-1-4`): **47/47 PASS**.
- Auditoría externa + 3 auditores internos (Helium Adversarial, Neon Escéptico Generalista, Neon Crítico de Optimalidad) + validación OpenCV de QR fragmentado.
