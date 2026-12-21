import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditModeOptions } from '../src/components/designer/ToolSettings';

const render = (mode: 'objects' | 'layers' | 'pages', objects = true) => renderToStaticMarkup(createElement(EditModeOptions, { mode, objects }));

describe('Edit mode dropdown: Object, Layer, and Page', () => {
  it('renders a compact listbox dropdown showing the active Edit target', () => {
    const htmlObj = render('objects');
    expect(htmlObj).toContain('aria-haspopup="listbox"');
    expect(htmlObj).toContain('Edit');
    expect(htmlObj).toContain('Object');

    const htmlLayer = render('layers');
    expect(htmlLayer).toContain('Layer');

    const htmlPage = render('pages');
    expect(htmlPage).toContain('Page');
  });
});
