import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shortcutGroups } from '../src/engine/shortcuts';
import { OPS } from '../src/engine/ops';
import { WORKFLOWS } from '../src/engine/skills';

/*
 * Three README sections come from the code, so neither README.md (EN) nor README.es.md (ES) ever promises a key,
 * a tool or a flow the app lacks: shortcuts (shortcuts.ts), tools on results (OPS) and ready-made flows (WORKFLOWS).
 * After changing any of them: UPDATE_README=1 npx vitest run tests/readme-shortcuts.test.ts
 */
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

const TOOL_EN: Record<string, string> = {
  relight: 'Changes lighting while preserving the subject.',
  replace_background: 'Swaps the background while preserving subject edges and hair.',
  angle: 'Renders the same scene from another camera angle: front, profile, top-down…',
  upscale: 'Higher resolution and finer detail (×2 or ×4).',
  remove_bg: 'Cuts out the subject onto a transparent background.',
  reframe: 'Extends the scene to another aspect ratio: vertical, square, or widescreen.',
  reference_sheet: 'Character or object reference sheet (views, expressions, outfits) for consistency.',
  variations: 'Alternate versions keeping the same subject and style.',
  edit: 'Describe the change and apply it directly to the image.',
  animate: 'Turns a still image into a video clip.',
  extract_frame: 'Saves a video frame as an image.',
  continue: 'Generates a new clip starting where the previous one ended.',
  contact_sheet: 'Contact sheet showing the same scene from 6 or 9 angles.',
  grid_split: 'Splits a grid image into individual assets.',
  join_clips: 'Joins clips into one video, with optional background music.',
  video_upscale: 'Higher resolution and detail for a video clip.',
  video_edit: 'Describe a change and apply it across the clip.',
  video_extend: 'Extends a clip with new action.',
  edit_region: 'Paint a mask and edit only that region.',
  remove_object: 'Paint an object to remove it and fill the background.',
  create_voice: 'Creates a reusable voice from 5–30 s of clean speech.',
  transcribe: 'Converts a voice recording into text.',
  fx: 'Applies filters (brightness, saturation, blur…) or effects (glow, shadow, flare); editable FX layers in Designer.',
};
const FLOW_EN: Record<string, string> = {
  'image-to-video': 'Designs the keyframe image and animates it.',
  'product-pack': 'Hero, in-use, detail, and feature shots — or a specific format (packshot, banner, carousel, ads, try-on, CGI).',
  'character-sheet': 'Multiple character views, individual or combined on one sheet.',
  storyboard: 'Sequential frames that tell a story, as many as needed.',
  'social-set': 'Adapts one visual cleanly to 1:1, 4:5, and 9:16.',
  ugc: 'Creator-style vertical video: review, unboxing, try-on, or tutorial.',
  'shot-sequence': 'Keyframe image, opening clip, and seamless continuation.',
  story: 'Short story or episode with a consistent character, joined into one video.',
  'archviz-render': 'Architectural renders: hero view or multi-angle set of the same building.',
  'archviz-walkthrough': 'Turns an architectural render into a camera walkthrough.',
  'archviz-tour': 'Complete property tour: one clip per view, joined with optional music.',
  'archviz-sketch': 'From sketch, model, or floor plan to photorealistic render respecting the layout.',
  poster: 'Layered poster with editable background, headline, and accents.',
};

const TOOL_ES: Record<string, string> = {
  relight: 'Cambia la luz y conserva el sujeto.',
  replace_background: 'Cambia el fondo y conserva al sujeto, sus bordes y su pelo.',
  angle: 'La misma escena vista desde otra cámara: de frente, de perfil, desde arriba…',
  upscale: 'Más resolución y más detalle (×2 o ×4).',
  remove_bg: 'Recorta el sujeto sobre fondo transparente.',
  reframe: 'Amplía la escena a otro formato: vertical, cuadrado, panorámico.',
  reference_sheet: 'Hoja de referencia de un personaje u objeto (vistas, expresiones o vestuario) para mantenerlo igual después.',
  variations: 'Otras versiones con el mismo sujeto y estilo.',
  edit: 'Describe el cambio y se aplica a la imagen.',
  animate: 'Convierte la imagen en un vídeo.',
  extract_frame: 'Guarda un fotograma del vídeo como imagen.',
  continue: 'Un clip nuevo que arranca donde terminó el anterior.',
  contact_sheet: 'Hoja de contacto: la misma escena desde 9 o 6 ángulos.',
  grid_split: 'Corta una imagen en cuadrícula en imágenes sueltas.',
  join_clips: 'Une clips en un solo vídeo, con música de fondo si quieres.',
  video_upscale: 'Más resolución y detalle para un clip.',
  video_edit: 'Describe un cambio y se aplica a todo el clip.',
  video_extend: 'Alarga el clip con acción nueva.',
  edit_region: 'Pinta una zona y cambia solo esa parte.',
  remove_object: 'Pinta un objeto y desaparece; el fondo se rellena.',
  create_voice: 'Crea una voz reutilizable a partir de 5–30 s de habla limpia.',
  transcribe: 'Convierte una grabación de voz en texto.',
  fx: 'Un filtro (brillo, saturación, tono, blanco y negro, desenfoque…) o un efecto (glow, sombra, destello) en una imagen nueva; en el Designer son capas FX editables.',
};
const FLOW_ES: Record<string, string> = {
  'image-to-video': 'Diseña la imagen clave y después la anima.',
  'product-pack': 'Sesión de producto: principal, en uso, detalle y características; o un formato concreto (packshot, banner, carrusel, anuncios, try-on, CGI).',
  'character-sheet': 'Vistas de un personaje, sueltas o en una hoja.',
  storyboard: 'Viñetas que cuentan una historia, tantas como necesite.',
  'social-set': 'Una imagen adaptada a 1:1, 4:5 y 9:16.',
  ugc: 'Vídeo vertical estilo creador: reseña, unboxing, prueba o tutorial.',
  'shot-sequence': 'Imagen clave, un primer clip y su continuación.',
  story: 'Una historia corta o un episodio con un personaje que se repite, unido en un vídeo.',
  'archviz-render': 'Renders de arquitectura: una vista principal o varias del mismo edificio.',
  'archviz-walkthrough': 'Un render convertido en recorrido de cámara.',
  'archviz-tour': 'Tour completo de una propiedad: un clip por vista, unidos con música opcional.',
  'archviz-sketch': 'De boceto, maqueta o plano a render fotorrealista que respeta el diseño.',
  poster: 'Póster por capas: fondo, titular y acentos editables.',
};

const MEDIA_EN: Record<string, string> = { image: 'image', video: 'video', audio: 'audio', text: 'text' };
const MEDIA_ES: Record<string, string> = { image: 'imagen', video: 'vídeo', audio: 'audio', text: 'texto' };

const lineFor = (table: Record<string, string>, id: string, what: string, lang: string) => {
  if (!table[id]) throw new Error(`README: add a ${lang} line for ${what} "${id}" in tests/readme-shortcuts.test.ts`);
  return table[id];
};

function buildBlocks(lang: 'en' | 'es'): Record<string, string> {
  const media = lang === 'en' ? MEDIA_EN : MEDIA_ES;
  const tools = lang === 'en' ? TOOL_EN : TOOL_ES;
  const flows = lang === 'en' ? FLOW_EN : FLOW_ES;
  const localTag = lang === 'en' ? ' · free, local' : ' · gratis, local';
  const keysHeader = lang === 'en' ? '| Keys | Action |' : '| Teclas | Acción |';
  const toolsHeader = lang === 'en' ? '| Tool | From → to | What it does |' : '| Herramienta | De → a | Qué hace |';
  const flowsHeader = lang === 'en' ? '| Flow | What it produces |' : '| Flujo | Qué produce |';
  return {
    shortcuts: shortcutGroups().map((g) => `**${g.title}**\n\n${keysHeader}\n| --- | --- |\n${g.items.map((i) => `| ${cell(i.keys)} | ${cell(i.action)} |`).join('\n')}`).join('\n\n'),
    tools: `${toolsHeader}\n| --- | --- | --- |\n${Object.entries(OPS).map(([id, o]) => `| ${o.label} | ${media[o.input] ?? o.input} → ${media[o.output] ?? o.output}${o.engine === 'local' ? localTag : ''} | ${lineFor(tools, id, 'tool', lang)} |`).join('\n')}`,
    flows: `${flowsHeader}\n| --- | --- |\n${WORKFLOWS.map((w) => `| ${w.name} | ${lineFor(flows, w.id, 'flow', lang)} |`).join('\n')}`,
  };
}

function render(text: string, blocks: Record<string, string>, file: string): string {
  let out = text;
  for (const [name, body] of Object.entries(blocks)) {
    const re = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
    if (!re.test(out)) throw new Error(`${file} lacks the <!-- ${name}:start --> … <!-- ${name}:end --> block`);
    out = out.replace(re, (_m, start: string, end: string) => `${start}\n${body}\n${end}`);
  }
  return out;
}

describe('README sections generated from the code', () => {
  for (const [file, lang] of [['README.md', 'en'], ['README.es.md', 'es']] as const) {
    it(`${file} (${lang}): shortcuts, tools and flows match the code`, () => {
      const text = readFileSync(file, 'utf8');
      const expected = render(text, buildBlocks(lang), file);
      if (process.env.UPDATE_README === '1') writeFileSync(file, expected);
      else expect(text, `${file} is out of date: UPDATE_README=1 npx vitest run tests/readme-shortcuts.test.ts`).toBe(expected);
    });
  }
});
