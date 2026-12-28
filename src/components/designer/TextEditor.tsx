import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { TextLayer } from '../../engine/types';
import type { View } from '../../engine/design/viewCoordinates';
import { layoutText } from '../../engine/design/render';
import { fontStack } from '../../engine/design/doc';
import { PT_TO_PX, isJustifyAlign, lastLineAlignOf, resolveParagraph } from '../../engine/design/textJustify';
import {
  adjustRunsForTextEdit,
  applyAutoMarkdown,
  indentOffsetPx,
  indentSelectedLines,
  toggleTextRangeStyle,
  type InlineFormatProp,
} from '../../engine/design/richText';
import { hexShown } from '../../lib/color';

/* The in-place text editor over the canvas: a textarea placed and transformed like the text it edits (Stage.tsx),
 * paired with a live rich-text backdrop whenever inline runs[] are active so partial Bold/Italic/Underline/Strike
 * updates visibly in real time without closing the editor or spamming Undo on every keystroke. */
export function TextEditor({ layer, view, onDone, onPatch }: { layer: TextLayer; view: View; onDone: (text: string) => void; onPatch?: (patch: Partial<TextLayer>) => void }) {
  const [text, setText] = useState(layer.text);
  const [localRuns, setLocalRuns] = useState<TextLayer['runs']>(layer.runs);
  const ref = useRef<HTMLTextAreaElement>(null);
  const prevLayerText = useRef(layer.text);
  const runsDirtyRef = useRef(false);

  useEffect(() => {
    const textChangedExternally = layer.text !== prevLayerText.current && layer.text !== textRef.current;
    prevLayerText.current = layer.text;
    if (textChangedExternally) {
      setText(layer.text);
      textRef.current = layer.text;
    }
  }, [layer.text]);

  useEffect(() => {
    setLocalRuns(layer.runs);
    runsRef.current = layer.runs;
    runsDirtyRef.current = false;
  }, [layer.runs]);

  useEffect(() => {
    // Focus after the canvas mousedown has moved focus to <body>, or it would blur us at once. Keys typed before
    // that frame (a heavy page can delay it) are kept and written once focused, so the first letters are not lost.
    const early: string[] = [];
    const keep = (e: KeyboardEvent) => {
      if (document.activeElement === ref.current || e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      early.push(e.key);
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', keep, true);
    const t = requestAnimationFrame(() => {
      window.removeEventListener('keydown', keep, true);
      const el = ref.current;
      if (!el) return;
      el.focus();
      if (!early.length) return el.select();
      // Written into the box at once (not on the next render), so the keys that follow land after them.
      const typed = early.join('');
      el.value = typed;
      el.setSelectionRange(typed.length, typed.length);
      setText(typed);
    });
    return () => { cancelAnimationFrame(t); window.removeEventListener('keydown', keep, true); };
  }, []);

  const textRef = useRef(text);
  textRef.current = text;
  const runsRef = useRef(localRuns);
  runsRef.current = localRuns;
  const layerRef = useRef(layer);
  layerRef.current = layer;
  const onPatchRef = useRef(onPatch);
  onPatchRef.current = onPatch;

  const applyLineIndent = (delta: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const res = indentSelectedLines(textRef.current, el.selectionStart, el.selectionEnd, delta);
    if (res.text === textRef.current) return;
    const adjustedRuns = adjustRunsForTextEdit(runsRef.current, textRef.current, res.text);
    setText(res.text);
    textRef.current = res.text;
    setLocalRuns(adjustedRuns);
    runsRef.current = adjustedRuns;
    runsDirtyRef.current = false;
    onPatchRef.current?.({ text: res.text, ...(runsRef.current?.length || layerRef.current.runs?.length ? { runs: adjustedRuns } : {}) });
    requestAnimationFrame(() => {
      if (ref.current) ref.current.setSelectionRange(res.start, res.end);
    });
  };

  const applyInlineFormat = (prop: InlineFormatProp) => {
    const el = ref.current;
    const patchFn = onPatchRef.current;
    if (!el || !patchFn) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const curText = textRef.current;
    const currentLayer = { ...layerRef.current, text: curText, runs: runsRef.current };
    const fmtPatch = start < end
      ? toggleTextRangeStyle(currentLayer, start, end, prop)
      : toggleTextRangeStyle(currentLayer, 0, curText.length, prop);
    setLocalRuns(fmtPatch.runs);
    runsRef.current = fmtPatch.runs;
    runsDirtyRef.current = false;
    patchFn({ ...fmtPatch, text: curText });
    requestAnimationFrame(() => {
      if (ref.current) {
        ref.current.focus();
        ref.current.setSelectionRange(start, end);
      }
    });
  };

  useEffect(() => {
    const onIndent = (e: Event) => {
      const detail = (e as CustomEvent<{ delta: 1 | -1; layerId?: string }>).detail;
      if (detail?.layerId && detail.layerId !== layer.id) return;
      if (detail?.delta === 1 || detail?.delta === -1) applyLineIndent(detail.delta);
    };
    const onFormat = (e: Event) => {
      const detail = (e as CustomEvent<{ prop?: InlineFormatProp; layerId?: string }>).detail;
      if (detail?.layerId && detail.layerId !== layer.id) return;
      if (detail?.prop) applyInlineFormat(detail.prop);
    };
    window.addEventListener('ogs:text-editor-indent', onIndent);
    window.addEventListener('ogs:text-editor-format', onFormat);
    window.dispatchEvent(new CustomEvent('ogs:text-editor-state', { detail: { active: true, layerId: layer.id } }));
    return () => {
      window.removeEventListener('ogs:text-editor-indent', onIndent);
      window.removeEventListener('ogs:text-editor-format', onFormat);
      window.dispatchEvent(new CustomEvent('ogs:text-editor-state', { detail: { active: false, layerId: layer.id } }));
    };
  }, [layer.id]);

  const handleTextChange = (next: string) => {
    const prev = textRef.current;
    const shiftedRuns = adjustRunsForTextEdit(runsRef.current, prev, next);
    if (onPatch) {
      const md = applyAutoMarkdown(next, { ...layer, runs: shiftedRuns });
      if (md.changed) {
        setText(md.text);
        setLocalRuns(md.patch.runs);
        runsRef.current = md.patch.runs;
        runsDirtyRef.current = false;
        onPatch({ ...md.patch, text: md.text });
        return;
      }
    }
    setText(next);
    if (runsRef.current?.length || shiftedRuns?.length) {
      setLocalRuns(shiftedRuns);
      runsRef.current = shiftedRuns;
      runsDirtyRef.current = true;
    }
  };

  const lay = layoutText({ ...layer, text, runs: localRuns });
  const z = view.zoom;
  const para = resolveParagraph(layer.paragraph);
  const indentPx = (indentOffsetPx(layer) + para.indentLeft * PT_TO_PX) * z;
  const indentRightPx = para.indentRight * PT_TO_PX * z;
  const firstLinePx = para.firstLine * PT_TO_PX * z;
  const justified = isJustifyAlign(layer.align);
  const lastAlign = lastLineAlignOf(layer.align);
  const cssTextAlign: CSSProperties['textAlign'] = justified
    ? 'justify'
    : layer.align === 'center' || layer.align === 'right'
      ? layer.align
      : 'left';
  const cssTextAlignLast: CSSProperties['textAlignLast'] = justified
    ? (lastAlign === 'full' ? 'justify' : lastAlign)
    : undefined;
  const textColor = hexShown(layer.color, layer.colorOpacity);
  const hasStyledRuns = Boolean(localRuns?.length && localRuns.some((r) => r.bold || r.italic || r.underline || r.strike || r.color || r.href));

  const sharedBoxStyle: CSSProperties = {
    position: 'absolute',
    left: view.x + layer.x * z,
    top: view.y + layer.y * z,
    ...(layer.transform ? {
      transform: `matrix(${layer.transform[0]}, ${layer.transform[1]}, ${layer.transform[2]}, ${layer.transform[3]}, ${layer.transform[4] * z}, ${layer.transform[5] * z})`,
      transformOrigin: `${-layer.x * z}px ${-layer.y * z}px`,
    } : {}),
    width: Math.max(8, lay.width * z) + (layer.width > 0 ? 0 : layer.fontSize * 0.3 * z),
    height: lay.height * z + 2,
    paddingLeft: indentPx || undefined,
    paddingRight: indentRightPx || undefined,
    textIndent: firstLinePx || undefined,
    whiteSpace: layer.width > 0 ? 'pre-wrap' : 'pre',
    wordBreak: 'break-word',
    fontFamily: fontStack(layer.fontFamily),
    fontSize: layer.fontSize * z,
    fontWeight: layer.fontWeight,
    fontStyle: layer.italic ? 'italic' : 'normal',
    lineHeight: `${layer.lineHeight}`,
    letterSpacing: `${layer.letterSpacing * z}px`,
    textTransform: layer.textCase === 'upper' ? 'uppercase' : layer.textCase === 'lower' ? 'lowercase' : layer.textCase === 'title' ? 'capitalize' : undefined,
    textDecoration: [layer.underline || layer.href ? 'underline' : '', layer.strike ? 'line-through' : ''].filter(Boolean).join(' ') || undefined,
    textAlign: cssTextAlign,
    textAlignLast: cssTextAlignLast,
    paddingTop: ((layer.fontSize * layer.lineHeight - layer.fontSize) / 2) * z,
    boxSizing: 'border-box',
  };

  const renderStyledSegments = () => {
    const runs = [...(localRuns ?? [])].sort((a, b) => a.start - b.start);
    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    for (const r of runs) {
      const rs = Math.max(cursor, Math.min(text.length, r.start));
      const re = Math.max(rs, Math.min(text.length, r.end));
      if (rs > cursor) nodes.push(<span key={`p-${cursor}`}>{text.slice(cursor, rs)}</span>);
      if (re > rs) {
        const dec = [
          layer.underline || layer.href || r.underline || r.href ? 'underline' : '',
          layer.strike || r.strike ? 'line-through' : '',
        ].filter(Boolean).join(' ') || undefined;
        nodes.push(
          <span
            key={r.id || `r-${rs}`}
            style={{
              fontWeight: r.bold ? 700 : undefined,
              fontStyle: r.italic ? 'italic' : undefined,
              textDecoration: dec,
              color: r.color ?? undefined,
            }}
          >
            {text.slice(rs, re)}
          </span>,
        );
      }
      cursor = Math.max(cursor, re);
    }
    if (cursor < text.length) nodes.push(<span key={`p-${cursor}`}>{text.slice(cursor)}</span>);
    return nodes;
  };

  return (
    <>
      {hasStyledRuns && (
        <div
          aria-hidden="true"
          style={{
            ...sharedBoxStyle,
            color: textColor,
            pointerEvents: 'none',
            border: '1px solid transparent',
            overflow: 'hidden',
          }}
        >
          {renderStyledSegments()}
        </div>
      )}
      <textarea
        ref={ref}
        className="text-editor"
        value={text}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={() => {
          if (onPatch) {
            const md = applyAutoMarkdown(text, { ...layer, runs: runsRef.current });
            if (md.changed) {
              onPatch(md.patch);
              onDone(md.text);
              return;
            }
            if (runsDirtyRef.current) {
              onPatch({ runs: runsRef.current });
            }
          }
          onDone(text);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            if (document.querySelector('.popover')) return;
            e.preventDefault();
            (e.target as HTMLTextAreaElement).blur();
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            (e.target as HTMLTextAreaElement).blur();
          } else if (onPatch && (e.metaKey || e.ctrlKey)) {
            const k = e.key.toLowerCase();
            if (k === 'b') { e.preventDefault(); applyInlineFormat('bold'); }
            else if (k === 'i') { e.preventDefault(); applyInlineFormat('italic'); }
            else if (k === 'u') { e.preventDefault(); applyInlineFormat('underline'); }
          } else if (e.key === 'Tab') {
            e.preventDefault();
            applyLineIndent(e.shiftKey ? -1 : 1);
          }
          e.stopPropagation();
        }}
        style={{
          ...sharedBoxStyle,
          color: hasStyledRuns ? 'transparent' : textColor,
          caretColor: textColor,
        }}
        aria-label="Edit text"
      />
    </>
  );
}
