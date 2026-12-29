import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

vi.hoisted(() => Object.assign(globalThis, { window: { setTimeout, clearTimeout, addEventListener: () => undefined }, document: { addEventListener: () => undefined, visibilityState: 'visible' } }));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { allCommands, argsSchema, command } from '../src/engine/commands';
import { confirmSettingsSchema, findAssetsSchema, findModelsSchema, TOOLS } from '../src/engine/agent/tools';
import { COMPOSER_MODES, MEDIA_KINDS, MODEL_MEDIA_KINDS, VIEWABLE_MEDIA_KINDS, VISUAL_MEDIA_KINDS } from '../src/engine/types';
import { AGENT_ATTACHABLE } from '../src/engine/assetActions';

async function sha256(value: unknown): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Recorded before Part 5 replaced literal media enums with MEDIA_KINDS-derived tuples;
// updated after task/brand-easy (`library.item.auto_link`), task/color-profesional
// (new color/proof/develop/pdfx4 commands + expanded EXPORT_FORMATS in `export_design`),
// and task/ux-f1 (`designer.doc.crop`, `designer.develop.enable/auto/reset`, `studio.audio.trim_wav`),
// and task/audit-fixes (aligned `designer.doc.*` `side` max to `MAX_SIDE = 8192`),
// and task/designer-menus-b (shape/knife/palette/template/guide/grid commands).
// and task/dm-agente (designer.object.pick/group/ungroup/restack, designer.guide.move).
// and task/dm-r3c (26 parity commands: page.export, shape live/divide/invert, palette import/recolor, grids, global colors, placeholders, fade mask).
// and task/dm-ui4 (designer.page.arrange, designer.page.apply_template).
// and task/dm-ui5 (designer.workspace.set_background, plus replace/addExtraPages on designer.page.apply_template).
// and task/visual-styles-rescue (`library.style.{save,use,list}` and `Subject.styleSpec`).
// and task/b4-export (multi-page options on `pdfx4.commands.ts`, D76),
// and task/new-doc-presets (five more `BUILTIN_EXPORTS` ids in the `export_design` preset enum),
// and Hito 107 (agent commands parity `projects.*`/`documents.*`/`sessions.new` + `designer.compositor.set_mode`),
// and task/doc-pages-props-outline (`designer.doc.set_meta`, `designer.page.set_props`, semantic props on `designer.page.add`),
// and task/agent-mcp-install (7 `mcp.*` commands + `mcp` area in `find_commands`),
// and task/pdf-studio (12 `designer.pdf.*` commands + `designer.group.by_page` + `pairs` arrange + `scaleContent` resize),
// and task/text-justify (7 `align` modes + `justification`/`paragraph` on `designer.layer.{add_text,set}` & `layerDoc.ts`),
// and task/agent-text-parity-docs (rich text `runs`/`headingLevel`/`listStyle`/`indent`/`href` + `width` on `designer.layer.set`),
// and task/parametric-type-codes (`designer.code.insert_qr`, `designer.code.insert_barcode`, `designer.font.create_parametric`).
const BEFORE_HASHES = {
  tools: '9326c273f661b4b029ad123d87393dcfe238672e4192f05ce9b8027cd0c0707d',
  commands: '924a01c5dfe263876dfa8d88894b57f6ca140258b12c48d78ef425bb9c83151d',
  findModels: 'bc71d19692f96f5c81151b1f2ac85694a11800259c5fc448c6bb9c8346a8332f',
  findAssets: '9a26a4fa02ec1123d71f36d8774024e087e392762fa65dc3ec1cb1cb4eaaac5c',
};

describe('media tuple & published JSON schema parity (before/after Part 5)', () => {
  it('keeps every derived media tuple in its exact canonical order', () => {
    expect(MEDIA_KINDS).toEqual(['image', 'video', 'audio', 'model3d']);
    expect(COMPOSER_MODES).toEqual(['agent', 'image', 'video', 'audio', 'model3d']);
    expect(MODEL_MEDIA_KINDS).toEqual(['llm', 'image', 'video', 'audio', 'model3d']);
    expect(VISUAL_MEDIA_KINDS).toEqual(['image', 'video']);
    expect(VIEWABLE_MEDIA_KINDS).toEqual(['image', 'video', 'model3d']);
    expect(AGENT_ATTACHABLE).toEqual(['image', 'video', 'audio', 'model3d']);
  });

  it('produces the exact same JSON for every agent tool and every command schema as before refactoring', async () => {
    const commandSchemas = Object.fromEntries(
      allCommands().map((c): [string, unknown] => [c.id, argsSchema(c)]).sort(([a], [b]) => a.localeCompare(b)),
    );
    expect(await sha256(TOOLS)).toBe(BEFORE_HASHES.tools);
    expect(await sha256(commandSchemas)).toBe(BEFORE_HASHES.commands);
    expect(await sha256(z.toJSONSchema(findModelsSchema))).toBe(BEFORE_HASHES.findModels);
    expect(await sha256(z.toJSONSchema(findAssetsSchema))).toBe(BEFORE_HASHES.findAssets);
  });

  it('keeps exact enum order on touched tool and command schemas', () => {
    const tool = (name: string) => TOOLS.find((t) => t.function.name === name)?.function.parameters as Record<string, unknown>;
    expect(tool('confirm_settings')).toMatchObject({
      properties: { parts: { items: { properties: { kind: { enum: ['video', 'image'] } } } } },
    });
    expect(tool('propose_plan')).toMatchObject({
      properties: { steps: { items: { properties: { kind: { enum: ['image', 'video', 'audio', 'model3d', 'op', 'text', 'layer'] } } } } },
    });
    expect(confirmSettingsSchema.safeParse({ parts: [{ kind: 'video' }, { kind: 'image' }] }).success).toBe(true);
    expect(confirmSettingsSchema.safeParse({ parts: [{ kind: 'audio' }] }).success).toBe(false);

    expect(argsSchema(command('studio.asset.run_op')!)).toHaveProperty('properties.mode.enum', ['image', 'video', 'audio', 'model3d', 'agent']);
    expect(argsSchema(command('nodes.system.add')!)).toHaveProperty('properties.media_kind.enum', ['llm', 'image', 'video', 'audio', 'model3d']);
    expect(argsSchema(command('nodes.system.attach_model')!)).toHaveProperty('properties.media_kind.enum', ['llm', 'image', 'video', 'audio', 'model3d']);
    expect(argsSchema(command('nodes.node.edit')!)).toHaveProperty('properties.patch.properties.mediaKind.enum', ['llm', 'image', 'video', 'audio', 'model3d']);
    expect(argsSchema(command('nodes.node.add')!)).toHaveProperty('properties.data.oneOf', expect.arrayContaining([
      expect.objectContaining({
        properties: expect.objectContaining({
          kind: expect.objectContaining({ const: 'ref' }),
          mediaKind: expect.objectContaining({ enum: ['llm', 'image', 'video', 'audio', 'model3d'] }),
        }),
      }),
    ]));
  });
});
