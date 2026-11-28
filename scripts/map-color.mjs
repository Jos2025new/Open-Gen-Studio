/** Checked by map.mjs: professional color management (T1). */
export default {
  id: 'color-management',
  what: 'Gestión de color del Designer (T1): perfiles ICC CC0-1.0 y personalizados por SHA-256 en blobDb, motor LittleCMS WASM, comandos ADR 0030 y panel Color Setup en la barra superior.',
  sides: [
    ['src/engine/color/profiles.ts', 'export async function registerProfile'],
    ['src/engine/color/lcmsEngine.ts', 'export async function convertRgba8'],
    ['src/engine/color/docColor.ts', 'export async function convertDocProfile'],
    ['src/engine/design/color.commands.ts', "id: 'designer.color.inspect'"],
    ['src/components/designer/ColorSetupControl.tsx', 'export function ColorSetupControl'],
  ],
  tests: ['tests/color-icc-parse.test.ts', 'tests/color-engine-deltae.test.ts', 'tests/color-commands.test.ts'],
};
