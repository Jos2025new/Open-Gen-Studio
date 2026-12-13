import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MenuItem } from '../src/components/ui/primitives';

/* ARIA: the shared MenuItem is a menuitem inside menus and an option inside listboxes (InlineSelect, ExportFields). */
describe('MenuItem role', () => {
  it('menuitem by default, option (with aria-selected) when asked', () => {
    expect(renderToStaticMarkup(createElement(MenuItem, { label: 'A' }))).toContain('role="menuitem"');
    const opt = renderToStaticMarkup(createElement(MenuItem, { label: 'B', role: 'option', active: true }));
    expect(opt).toContain('role="option"');
    expect(opt).toContain('aria-selected="true"');
  });
  it('the listboxes use options', () => {
    for (const f of ['src/components/designer/InlineControls.tsx', 'src/components/designer/ExportFields.tsx']) expect(readFileSync(f, 'utf8')).toMatch(/role="listbox"[\s\S]*<MenuItem role="option"/);
  });
});
