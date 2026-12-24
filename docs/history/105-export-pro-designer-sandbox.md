# 105 — Export Pro, Reorganización `Transform & Page` y verificación `dev:sandbox` (`task/export-pro-designer`)

**Fecha:** 2026-12-24  
**Rama:** `task/export-pro-designer` (commits `6683b8bb..530435e8`)

## Cambios integrados
1. **Export Pro y codificadores (`6683b8bb`, `b9cb271a`, `c5ea7757`, `43f6db85`):**
   - `server/pngPhys.mjs` + `server/pngPhys.d.mts`: inyección/lectura pura ESM de chunk `pHYs` (con guarda cross-realm `isUint8Bytes` para `Buffer` de Node y `Uint8Array`), aplicada tanto en PNG 8-bit (`exportRaster.ts`) como en PNG 16-bit (`server/color-io.mjs`).
   - `server/color-io.mjs`: techo elevado a **`512 MiB`** con pre-check de dimensiones/`Content-Length` y buffer único (`Buffer.allocUnsafe(expectedBytes)`), cubriendo A4/A3/24 MP/A2 a 300 DPI y hasta `8192×8192` sin error `413` ni pico doble de RAM; compresión TIFF configurable (`none | lzw | deflate` en `tiff16`, rechazando `jpeg` para evitar degradación silenciosa a 8-bit; `none | lzw | deflate | jpeg + quality` en `tiff-cmyk`); densidad física `xres/yres` directo en `.tiff(...)` preservando CMYK + FOGRA39 sin `withMetadata()`.
   - `precisionComposition.ts`, `highPrecisionExport.ts`, `exportJob.ts`, `pagesExport.ts`: soporte completo de `Pages` (multi-página → ZIP), `Drawing`, `Selection` (objetos y píxeles), `Layer`, `Size`, `Scales` y `DPI` en formatos raster de alta precisión (`png16`, `tiff16`, `tiff-cmyk`, `exr-half`, `exr-float`, `avif-lossless`); composición por franjas con `yield` y `AbortSignal` cancelable; capas `FX` (`clip` y `below`) soportadas con aviso explícito en `notices`; `encodeViaBackend` aislado (preparado para streaming nativo Tauri/Rust en Desktop Windows/Linux); `bleedMm` y `cropMarks` conectados a `pdfx4`.
2. **UI `ExportPanel` + pulido `NewDocumentDialog` (`ac5ee6f4`, `d4b3468f`, `530435e8`):**
   - Desbloqueados scopes y `Size`/`Scales`/`DPI` (solo metadato físico, sin remuestrear píxeles) en alta precisión raster; normalización automática `tiff-cmyk(jpeg) → tiff16(lzw)`; preservación de `whole-objects` al cambiar a `PDF` (reseteando solo `Pages`).
   - Eliminados controles duplicados de `Bleed`/`Crop marks`/`PPI` en el popover `Format options`; extracción de `ExportProBlocks.tsx` (`<= 30 KB`); ancho `is-xs`/`is-sm` en `rem` para no recortar `300`/`Auto`; `Escape` en `NewDocumentDialog` cierra solo el `Popover` abierto sin cerrar el modal.
3. **Reorganización de `Transform & Page` (`84989127`):**
   - `transform` renombrado a **`Page & crop`** (`shortLabel: 'Page'`, preservando `localStorage` y tecla `N`), nuevo módulo opcional **`guides`** (**`Guides & rulers`**, icono `Ruler`), y **`Align`** consolidado en **`Properties`** (`props`, `#designer-align-panel` único; eliminado de `ToolModule` y quitada la delegación `delegatedTransform`; `DocumentMenu` «Properties» apuntado a `props`).

## Verificación
- **Adversarial Helium (`tests/adversarial-export-pro-designer.test.tsx`):** `16/16` PASS (destapó y cerró bug cross-realm `Buffer` en `server/pngPhys.mjs`, `c5ea7757`).
- **Auditoría externa Neon (DRY/KISS/arquitectura):** `FUSIONABLE CON AJUSTES` (`0` P0, `3` P1 + P2s aplicados en `43f6db85` y `530435e8`).
- **Verificación visual en `dev:sandbox` (`127.0.0.1:5183`, `0` `console.error`/`pageerror`):**
  - Capturas ANTES/DESPUÉS en Desktop (`1440×900`) y Móvil (`390×844`) de `New Document`, `Properties` / `Page & crop` / `Guides & rulers` y `ExportPanel` (`TIFF 16-bit`, `TIFF CMYK`, `PDF Print shop`, `PDF/X-4`).
  - Cerrados en vivo: **`C0`** (`Save error · Disk copy pending` al detener el servidor), **`D43`** (booleanas), **`D61`** (SVG + vista previa PDF con transparencia) y spot-check **`051`** (hit-test elipse, SVG con FX Glow, Trim en capa vacía).
