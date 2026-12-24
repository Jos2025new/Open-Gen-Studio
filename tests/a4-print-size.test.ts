import { describe, expect, it } from 'vitest';
import { newBlankDoc } from '../src/engine/design/docActions';
import { DOC_PRESETS, presetSizeIn } from '../src/engine/design/doc';
import { PAGE_PRESETS } from '../src/engine/design/pagePresets';
import { newSession } from '../src/store/store';

const a4 = DOC_PRESETS.find((p) => p.id === 'a4')!;

describe('A4 is a 300 dpi paper size everywhere', () => {
  it('matches the A4 of the New document dialog', () => {
    const dialog = PAGE_PRESETS.find((p) => p.width === a4.width && p.height === a4.height);
    expect(dialog?.dpi).toBe(300);
    expect(a4.dpi).toBe(300);
  });
  it('a new document keeps the resolution, and screen presets stay without one', () => {
    const sid = newSession();
    expect(newBlankDoc(sid, a4)).toMatchObject({ width: 2480, height: 3508, dpi: 300 });
    expect(newBlankDoc(sid, DOC_PRESETS[0]).dpi).toBeUndefined();
  });
  it('resizing an existing document follows its own resolution', () => {
    expect(presetSizeIn({}, a4)).toEqual({ width: 1240, height: 1754 });
    expect(presetSizeIn({ dpi: 300 }, a4)).toEqual({ width: 2480, height: 3508 });
    expect(presetSizeIn({ dpi: 72 }, DOC_PRESETS[0])).toEqual({ width: DOC_PRESETS[0].width, height: DOC_PRESETS[0].height });
  });
});
