# Estudios Paramétricos en Designer (Type Studio y QR & Barcode)

Open Gen Studio incluye dos estudios paramétricos accesibles desde el hub **Tools** del Panel Rail derecho (junto a **AI Tools**, navegables con las píldoras `All | AI Tools | Type Studio | QR & Barcode`).

## 1. Parametric QR & Barcode Studio
- **Flujo:** `Attach · Design · Derive » Generate` (insertar como capa vectorial editable en el lienzo o descargar `.svg`).
- **QR (ISO/IEC 18004):** versiones 1–40, ECC `L / M / Q / H`, plantillas guiadas (**URL**, **Text**, **Wi-Fi**, **vCard**, **Email**, **GS1 Digital Link**), estilos de módulo (`Square`, `Round`, `Dots`, `Diamond`), finders, colores, placa de fondo y logo central raster (`PNG/JPG/WebP/GIF`, incluido en exportación SVG).
- **Códigos 1D:** `Code 128` (ASCII imprimible 32–126), `EAN-13`, `UPC-A` (extensión 5X ISO 15420), `Code 39` e `ITF-14`, con compensación de ganancia (`BWR`), texto legible sincronizado y chequeos heurísticos de contraste, zona muda y ancho mínimo de barra.
- **Re-edición y round-trip:** toda capa insertada conserva su receta en `codeSpec`; selecciónala y pulsa **Edit parameters** en `Properties` o en **Tools → QR & Barcode** para actualizarla en sitio (en un único paso de deshacer atómico). También puedes importar un código externo (SVG de OGS con metadatos, `BarcodeDetector` donde la plataforma lo soporte, o decodificador 1D integrado).

## 2. Parametric Type Studio
- **Panel lateral y Glyph Studio:** el panel **Tools → Type Studio** comparte el proyecto en tiempo real con el modal **Glyph Studio** (`useTypeStudioStore`).
- **Entradas:** alfabeto base de esqueletos editables, dibujo libre por glifo, vectorización desde imagen (hoja o carácter suelto) e importación de fuentes `.ttf/.otf` (`U+0020–U+024F` + `€`).
- **Ejes globales:** `Weight`, `Width`, `Slant`, `x-Height`, `Contrast`, `Roundness`, `Serifs`, `Tracking`, `Monospace` y `Optical overshoot`. En proyectos compuestos solo por contornos importados/trazados, los ejes sin efecto (`Contrast`, `Serifs`, y `Roundness` en peso neutro) se deshabilitan de forma explícita.
- **Salida:** compila un archivo OpenType `.otf` descargable o lo instala directamente en la sesión actual y/o en **Library** para aplicarlo a capas de texto en Designer.

## 3. Comandos de agente
- `designer.code.insert_qr` — inserta una capa vectorial QR paramétrica.
- `designer.code.insert_barcode` — inserta una capa vectorial 1D (+ texto legible opcional) en un solo paso de historial.
- `designer.font.create_parametric` — compila e instala una fuente paramétrica `.otf` (y opcionalmente inserta texto de muestra).
