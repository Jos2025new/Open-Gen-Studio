/** Checked by map.mjs: professional color management (T1–T2) and export artifact retrieval (T8 base). */
export default {
  id: 'color-management',
  what: 'Gestión de color del Designer (T1/T2) y entrega de artefactos de exportación (T8 base): perfiles ICC CC0-1.0/SHA-256, motor LittleCMS WASM, pintura exacta por ID estable (RGB/HSL/Lab/CMYK), comandos ADR 0030, panel Color Setup/ColorSpaces y bridge/CLI `ogs fetch`.',
  sides: [
    ['src/engine/color/profiles.ts', 'export async function registerProfile'],
    ['src/engine/color/lcmsEngine.ts', 'export async function convertRgba8'],
    ['src/engine/color/docColor.ts', 'export async function convertDocProfile'],
    ['src/engine/color/paint.ts', 'export async function inspectColorChannels'],
    ['src/engine/design/color.commands.ts', "id: 'designer.color.inspect'"],
    ['src/engine/design/paint.commands.ts', "id: 'designer.paint.inspect'"],
    ['src/engine/design/exportArtifact.commands.ts', "id: 'designer.doc.export_artifact'"],
    ['server/external-cli-artifacts.mjs', 'export function createArtifactStore'],
    ['src/components/designer/ColorSetupControl.tsx', 'export function ColorSetupControl'],
    ['src/components/designer/ColorSpacesPanel.tsx', 'export function ColorSpacesPanel'],
  ],
  tests: [
    'tests/color-icc-parse.test.ts',
    'tests/color-engine-deltae.test.ts',
    'tests/color-commands.test.ts',
    'tests/color-paint.test.ts',
    'tests/external-cli-artifacts.test.ts',
  ],
};
