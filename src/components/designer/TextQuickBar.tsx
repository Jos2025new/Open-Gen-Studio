import { useEffect, useState, type ReactNode } from 'react';
import type { DesignDoc, Layer, TextAlign, TextLayer, TextStyle } from '../../engine/types';
import type { HeadingLevel, TextListStyle } from '../../engine/shapeSpec';
import { activeLayer } from '../../engine/design/doc';
import { patchLayer } from '../../engine/design/actions';
import { pagesOf } from '../../engine/design/pages';
import { isJustifyAlign } from '../../engine/design/textJustify';
import { JustificationLink } from './JustificationPopover';
import {
  HEADING_PRESETS,
  MAX_TEXT_INDENT,
  clampIndent,
  clearTextFormattingPatch,
  headingPatch,
  normalizeHref,
  toggleTextRangeStyle,
} from '../../engine/design/richText';
import { tokenOf, tokenPatch } from '../../engine/design/tokenBind';
import { setUi, toast, useStore } from '../../store/store';
import { CheckSquare, Eraser, Link2, Link2Off } from '../ui/icons';
import { Popover, usePopover } from '../ui/Popover';
import { InlineColor, InlineSelect } from './InlineControls';
import { FontField } from './TokenFields';
import './TextQuickBar.css';

const WEIGHT_OPTIONS = [100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => ({ value: String(w), label: String(w) }));

function SvgIcon({ children, size = 16 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

const HeadingGlyph = () => <SvgIcon><path d="M6 4v16" /><path d="M18 4v16" /><path d="M6 12h12" /></SvgIcon>;
const BoldGlyph = () => <SvgIcon><path d="M6 4h8a4 4 0 0 1 0 8H6z" /><path d="M6 12h9a4 4 0 0 1 0 8H6z" /></SvgIcon>;
const ItalicGlyph = () => <SvgIcon><line x1="19" y1="4" x2="10" y2="4" /><line x1="14" y1="20" x2="5" y2="20" /><line x1="15" y1="4" x2="9" y2="20" /></SvgIcon>;
const UnderlineGlyph = () => <SvgIcon><path d="M6 4v6a6 6 0 0 0 12 0V4" /><line x1="4" y1="20" x2="20" y2="20" /></SvgIcon>;
const StrikeGlyph = () => <SvgIcon><path d="M16 4H9a3 3 0 0 0-2.83 4" /><path d="M14 12a4 4 0 0 1 0 8H6" /><line x1="4" y1="12" x2="20" y2="12" /></SvgIcon>;
const ALIGN_BASIC: ReadonlyArray<readonly [TextAlign, string]> = [
  ['left', 'Align left'],
  ['center', 'Align center'],
  ['right', 'Align right'],
];
const ALIGN_JUSTIFY: ReadonlyArray<readonly [TextAlign, string]> = [
  ['justify-left', 'Justify left'],
  ['justify-center', 'Justify center'],
  ['justify-right', 'Justify right'],
  ['justify-all', 'Justify all lines'],
];
const AlignGlyph = ({ align }: { align: TextAlign }) => (
  <SvgIcon>
    <line x1="3" y1="6" x2="21" y2="6" />
    {align === 'center' ? (
      <>
        <line x1="6" y1="12" x2="18" y2="12" />
        <line x1="5" y1="18" x2="19" y2="18" />
      </>
    ) : align === 'right' ? (
      <>
        <line x1="9" y1="12" x2="21" y2="12" />
        <line x1="7" y1="18" x2="21" y2="18" />
      </>
    ) : align === 'justify-left' ? (
      <>
        <line x1="3" y1="12" x2="21" y2="12" />
        <line x1="3" y1="18" x2="14" y2="18" />
      </>
    ) : align === 'justify-center' ? (
      <>
        <line x1="3" y1="12" x2="21" y2="12" />
        <line x1="7" y1="18" x2="17" y2="18" />
      </>
    ) : align === 'justify-right' ? (
      <>
        <line x1="3" y1="12" x2="21" y2="12" />
        <line x1="10" y1="18" x2="21" y2="18" />
      </>
    ) : align === 'justify-all' ? (
      <>
        <line x1="3" y1="12" x2="21" y2="12" />
        <line x1="3" y1="18" x2="21" y2="18" />
      </>
    ) : (
      <>
        <line x1="3" y1="12" x2="15" y2="12" />
        <line x1="3" y1="18" x2="17" y2="18" />
      </>
    )}
  </SvgIcon>
);
const BulletListGlyph = () => <SvgIcon><line x1="9" y1="6" x2="20" y2="6" /><line x1="9" y1="12" x2="20" y2="12" /><line x1="9" y1="18" x2="20" y2="18" /><circle cx="4.5" cy="6" r="1" fill="currentColor" /><circle cx="4.5" cy="12" r="1" fill="currentColor" /><circle cx="4.5" cy="18" r="1" fill="currentColor" /></SvgIcon>;
const NumberListGlyph = () => <SvgIcon><line x1="10" y1="6" x2="21" y2="6" /><line x1="10" y1="12" x2="21" y2="12" /><line x1="10" y1="18" x2="21" y2="18" /><path d="M4 6h1v4" /><path d="M4 10h2" /><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" /></SvgIcon>;
const IndentIncGlyph = () => <SvgIcon><polyline points="3 8 7 12 3 16" /><line x1="11" y1="6" x2="21" y2="6" /><line x1="11" y1="12" x2="21" y2="12" /><line x1="11" y1="18" x2="21" y2="18" /></SvgIcon>;
const IndentDecGlyph = () => <SvgIcon><polyline points="7 8 3 12 7 16" /><line x1="11" y1="6" x2="21" y2="6" /><line x1="11" y1="12" x2="21" y2="12" /><line x1="11" y1="18" x2="21" y2="18" /></SvgIcon>;

const keepFocus = (e: React.MouseEvent) => e.preventDefault();

/** Canva / Adobe Express-style scrollable rich text quick bar: H1–H4, B/I/U/S, Align, Lists, Indent, Link, Size, Color, Font, Weight, Clear. */
export function TextQuickBar({ sessionId, doc, mode = 'text' }: { sessionId: string; doc: DesignDoc; mode?: 'text' | 'edit' }) {
  const active = activeLayer(doc);
  const selectedText: TextLayer | null = active?.type === 'text' && !active.locked ? active : null;
  const uiText = useStore((s) => s.ui.text);
  const cur: TextStyle = selectedText ?? uiText;

  const headingPop = usePopover();
  const alignPop = usePopover();
  const linkPop = usePopover();
  const [hrefDraft, setHrefDraft] = useState(cur.href ?? '');

  useEffect(() => {
    if (linkPop.open) setHrefDraft(cur.href ?? '');
  }, [linkPop.open, cur.href]);

  const apply = (patch: Partial<TextStyle>) => {
    if (selectedText) {
      patchLayer(sessionId, doc.id, selectedText.id, patch as Partial<Layer>);
    } else {
      setUi({
        text: { ...useStore.getState().ui.text, ...patch },
        ...(patch.color !== undefined ? { textColorCustom: true } : {}),
      });
    }
  };

  const isBold = (cur.fontWeight ?? 400) >= 600;
  const indent = clampIndent(cur.indent);
  const toggleList = (style: TextListStyle) => {
    const nextStyle = cur.listStyle === style ? undefined : style;
    if (selectedText && (style === 'check' || cur.listStyle === 'check')) {
      const lines = selectedText.text.split('\n');
      const nextText = nextStyle === 'check'
        ? lines.map((l) => {
          const m = /^([\t \u2003]*)(.*)$/.exec(l);
          const lead = m ? m[1] : '';
          const body = m ? m[2] : l;
          return !body.trim() || body.startsWith('☐ ') || body.startsWith('☑ ') ? l : `${lead}☐ ${body}`;
        }).join('\n')
        : lines.map((l) => l.replace(/^([\t \u2003]*)(?:☐|☑)\s/, '$1')).join('\n');
      patchLayer(sessionId, doc.id, selectedText.id, { listStyle: nextStyle, text: nextText } as Partial<Layer>);
      return;
    }
    apply({ listStyle: nextStyle });
  };
  const [editorActive, setEditorActive] = useState(() => Boolean(typeof document !== 'undefined' && document.querySelector('textarea.text-editor')));
  useEffect(() => {
    const sync = (e: Event) => {
      const active = (e as CustomEvent<{ active?: boolean }>).detail?.active;
      setEditorActive(typeof active === 'boolean' ? active : Boolean(document.querySelector('textarea.text-editor')));
    };
    window.addEventListener('ogs:text-editor-state', sync);
    return () => window.removeEventListener('ogs:text-editor-state', sync);
  }, []);
  const stepIndent = (delta: 1 | -1) => {
    if (editorActive || (typeof document !== 'undefined' && document.querySelector('textarea.text-editor'))) {
      window.dispatchEvent(new CustomEvent('ogs:text-editor-indent', { detail: { delta, layerId: selectedText?.id } }));
      return;
    }
    apply({ indent: clampIndent(indent + delta) });
  };
  const canIndentPerLine = Boolean(selectedText && (editorActive || (typeof document !== 'undefined' && document.querySelector('textarea.text-editor'))));
  const pages = pagesOf(doc);

  const commitHref = () => {
    const raw = hrefDraft.trim();
    if (!raw) {
      apply({ href: undefined });
      linkPop.close();
      return;
    }
    const normalized = normalizeHref(raw);
    if (!normalized) {
      toast('Enter a valid URL (https://...) or #page:id', 'error');
      return;
    }
    apply({ href: normalized, underline: true });
    linkPop.close();
  };

  const toggleRunProp = (prop: 'bold' | 'italic' | 'underline' | 'strike', patch: Partial<TextStyle>) => {
    const editorEl = typeof document !== 'undefined'
      ? (document.querySelector('textarea.text-editor') as HTMLTextAreaElement | null)
      : null;
    if (
      selectedText
      && editorEl
      && editorEl.selectionStart < editorEl.selectionEnd
      && !(editorEl.selectionStart === 0 && editorEl.selectionEnd >= editorEl.value.length)
    ) {
      window.dispatchEvent(new CustomEvent('ogs:text-editor-format', { detail: { prop, layerId: selectedText.id } }));
      return;
    }
    if (selectedText) {
      apply(toggleTextRangeStyle(selectedText, 0, selectedText.text.length, prop));
      return;
    }
    apply(patch);
  };

  const clearFormatting = () => {
    const base = clearTextFormattingPatch();
    if (selectedText) {
      const cleanedText = selectedText.text
        .split('\n')
        .map((l) => l.replace(/^([\t \u2003]*)(?:☐|☑)\s/, '$1'))
        .join('\n');
      patchLayer(sessionId, doc.id, selectedText.id, { ...base, text: cleanedText, runs: undefined } as Partial<Layer>);
      return;
    }
    apply(base);
  };

  const typographyControls = (
    <>
      <FontField value={cur} onChange={apply} />
      <InlineSelect label="Weight" value={String(cur.fontWeight)} options={WEIGHT_OPTIONS} onChange={(v) => apply({ fontWeight: Number(v) })} />
      <div className="trb-size" role="group" aria-label="Font size">
        <button type="button" className="trb-size-step" aria-label="Decrease font size" onMouseDown={keepFocus} onClick={() => apply({ fontSize: Math.max(6, Math.round(cur.fontSize - (cur.fontSize > 24 ? 4 : 2))) })}>−</button>
        <span className="trb-size-val">{Math.round(cur.fontSize)}</span>
        <button type="button" className="trb-size-step" aria-label="Increase font size" onMouseDown={keepFocus} onClick={() => apply({ fontSize: Math.min(500, Math.round(cur.fontSize + (cur.fontSize >= 24 ? 4 : 2))) })}>+</button>
      </div>
      <InlineColor
        label="Color"
        value={cur.color}
        iconOnly
        alpha={{ value: cur.colorOpacity ?? 1, onChange: (o) => apply({ colorOpacity: o < 1 ? o : undefined }) }}
        token={tokenOf(cur, 'color')}
        onChange={(c, t, p) => apply({ ...tokenPatch('color', c, t, p), colorValue: undefined })}
      />
    </>
  );

  return (
    <div
      className="text-rich-bar"
      role="toolbar"
      aria-label="Text formatting"
      onWheel={(e) => {
        const el = e.currentTarget;
        if (el.scrollWidth <= el.clientWidth) return;
        const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        if (delta !== 0) { el.scrollLeft += delta; e.preventDefault(); e.stopPropagation(); }
      }}
    >
      {mode === 'edit' && (
        <>
          {typographyControls}
          <span className="trb-sep" aria-hidden="true" />
        </>
      )}
      <button
        ref={headingPop.ref}
        type="button"
        className={`trb-btn${cur.headingLevel ? ' is-on' : ''}`}
        aria-label="Heading level"
        aria-haspopup="menu"
        aria-expanded={headingPop.open}
        data-tip="Heading (H1–H4 / Body)"
        onMouseDown={keepFocus}
        onClick={headingPop.toggle}
      >
        {cur.headingLevel ? <span className="trb-badge">H{cur.headingLevel}</span> : <HeadingGlyph />}
      </button>
      <Popover open={headingPop.open} anchor={headingPop.ref} onClose={headingPop.close} width={170} align="start" placement="top-start" label="Heading level">
        <div className="trb-heading-menu" role="menu">
          {HEADING_PRESETS.map((p) => {
            const on = (cur.headingLevel ?? null) === p.level;
            return (
              <button
                key={p.short}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                className={`trb-heading-opt${on ? ' is-on' : ''}`}
                onMouseDown={keepFocus}
                onClick={() => { apply(headingPatch(p.level as HeadingLevel | null)); headingPop.close(); }}
              >
                <span className="trb-heading-short">{p.short}</span>
                <span className="trb-heading-label">{p.label}</span>
                <span className="trb-heading-px">{p.fontSize}</span>
              </button>
            );
          })}
        </div>
      </Popover>

      <button type="button" className={`trb-btn${isBold ? ' is-on' : ''}`} aria-label="Bold" aria-pressed={isBold} data-tip="Bold (Ctrl+B)" onMouseDown={keepFocus} onClick={() => toggleRunProp('bold', { fontWeight: isBold ? 400 : 700 })}><BoldGlyph /></button>
      <button type="button" className={`trb-btn${cur.italic ? ' is-on' : ''}`} aria-label="Italic" aria-pressed={!!cur.italic} data-tip="Italic (Ctrl+I)" onMouseDown={keepFocus} onClick={() => toggleRunProp('italic', { italic: !cur.italic })}><ItalicGlyph /></button>
      <button type="button" className={`trb-btn${cur.underline ? ' is-on' : ''}`} aria-label="Underline" aria-pressed={!!cur.underline} data-tip="Underline (Ctrl+U)" onMouseDown={keepFocus} onClick={() => toggleRunProp('underline', { underline: !cur.underline })}><UnderlineGlyph /></button>
      <button type="button" className={`trb-btn${cur.strike ? ' is-on' : ''}`} aria-label="Strikethrough" aria-pressed={!!cur.strike} data-tip="Strikethrough" onMouseDown={keepFocus} onClick={() => toggleRunProp('strike', { strike: !cur.strike })}><StrikeGlyph /></button>

      <span className="trb-sep" aria-hidden="true" />

      <button
        ref={alignPop.ref}
        type="button"
        className={`trb-btn${alignPop.open ? ' is-on' : ''}`}
        aria-label={`Align ${cur.align}`}
        aria-haspopup="menu"
        aria-expanded={alignPop.open}
        data-tip={`Align: ${cur.align}`}
        onMouseDown={keepFocus}
        onClick={alignPop.toggle}
      >
        <AlignGlyph align={cur.align} />
      </button>
      <Popover open={alignPop.open} anchor={alignPop.ref} onClose={alignPop.close} width={172} align="start" placement="top-start" label="Text alignment">
        <div className="trb-heading-menu" role="menu">
          {ALIGN_BASIC.map(([value, label]) => {
            const on = cur.align === value;
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                className={`trb-heading-opt${on ? ' is-on' : ''}`}
                onMouseDown={keepFocus}
                onClick={() => { apply({ align: value }); alignPop.close(); }}
              >
                <AlignGlyph align={value} />
                <span className="trb-heading-label">{label}</span>
              </button>
            );
          })}
          <div className="trb-menu-sep" role="separator" />
          {ALIGN_JUSTIFY.map(([value, label]) => {
            const on = cur.align === value;
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                className={`trb-heading-opt${on ? ' is-on' : ''}`}
                onMouseDown={keepFocus}
                onClick={() => { apply({ align: value }); alignPop.close(); }}
              >
                <AlignGlyph align={value} />
                <span className="trb-heading-label">{label}</span>
              </button>
            );
          })}
        </div>
      </Popover>
      {isJustifyAlign(cur.align) && (
        <JustificationLink
          value={cur.justification}
          onAutoLeading
          onChange={(justification, extra) => apply({ justification, ...extra })}
        />
      )}
      <button type="button" className={`trb-btn${cur.listStyle === 'bullet' ? ' is-on' : ''}`} aria-label="Bulleted list" aria-pressed={cur.listStyle === 'bullet'} data-tip="Bulleted list" onMouseDown={keepFocus} onClick={() => toggleList('bullet')}><BulletListGlyph /></button>
      <button type="button" className={`trb-btn${cur.listStyle === 'number' ? ' is-on' : ''}`} aria-label="Numbered list" aria-pressed={cur.listStyle === 'number'} data-tip="Numbered list" onMouseDown={keepFocus} onClick={() => toggleList('number')}><NumberListGlyph /></button>
      <button type="button" className={`trb-btn${cur.listStyle === 'check' ? ' is-on' : ''}`} aria-label="Checklist" aria-pressed={cur.listStyle === 'check'} data-tip="Checklist" onMouseDown={keepFocus} onClick={() => toggleList('check')}><CheckSquare size={15} /></button>
      <button type="button" className="trb-btn" aria-label="Increase indent" disabled={!canIndentPerLine && indent >= MAX_TEXT_INDENT} data-tip="Increase indent (Tab)" onMouseDown={keepFocus} onClick={() => stepIndent(1)}><IndentIncGlyph /></button>
      <button type="button" className="trb-btn" aria-label="Decrease indent" disabled={!canIndentPerLine && indent <= 0} data-tip="Decrease indent (Shift+Tab)" onMouseDown={keepFocus} onClick={() => stepIndent(-1)}><IndentDecGlyph /></button>

      <span className="trb-sep" aria-hidden="true" />

      <button
        ref={linkPop.ref}
        type="button"
        className={`trb-btn${cur.href ? ' is-on' : ''}`}
        aria-label="Link"
        aria-pressed={!!cur.href}
        aria-haspopup="dialog"
        aria-expanded={linkPop.open}
        data-tip={cur.href ? `Link: ${cur.href}` : 'Add link (exported in PDF)'}
        onMouseDown={keepFocus}
        onClick={linkPop.toggle}
      >
        <Link2 size={15} />
      </button>
      <Popover open={linkPop.open} anchor={linkPop.ref} onClose={linkPop.close} width={260} align="end" placement="top-start" label="Interactive link">
        <div className="trb-link-pop">
          <span className="trb-link-title">Interactive link (PDF)</span>
          <form className="trb-link-form" onSubmit={(e) => { e.preventDefault(); commitHref(); }}>
            <input
              type="text"
              className="trb-link-input"
              placeholder="https://example.com or #page:..."
              aria-label="Link URL"
              value={hrefDraft}
              onChange={(e) => setHrefDraft(e.target.value)}
            />
            <button type="submit" className="trb-link-save">Save</button>
          </form>
          {pages.length > 1 && (
            <div className="trb-link-pages">
              <span className="trb-link-sub">Jump to page</span>
              <div className="trb-link-page-chips">
                {pages.map((pg, i) => {
                  const target = `#page:${pg.id}`;
                  return (
                    <button
                      key={pg.id}
                      type="button"
                      className={`trb-page-chip${cur.href === target ? ' is-on' : ''}`}
                      onClick={() => { apply({ href: target, underline: true }); linkPop.close(); }}
                    >
                      {pg.name || `Page ${i + 1}`}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {cur.href && (
            <button
              type="button"
              className="trb-link-remove"
              onClick={() => { apply({ href: undefined }); linkPop.close(); }}
            >
              <Link2Off size={13} /> Remove link
            </button>
          )}
        </div>
      </Popover>

      {mode !== 'edit' && (
        <>
          <span className="trb-sep" aria-hidden="true" />
          {typographyControls}
        </>
      )}

      <button type="button" className="trb-btn" aria-label="Clear formatting" data-tip="Clear formatting" onMouseDown={keepFocus} onClick={clearFormatting}><Eraser size={15} /></button>
    </div>
  );
}
