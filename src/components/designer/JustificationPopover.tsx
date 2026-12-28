import { useEffect, useRef, useState } from 'react';
import type { SingleWordAlign, TextJustification } from '../../engine/shapeSpec';
import { openHistoryGroup } from '../../engine/design/history';
import {
  cleanJustification,
  isDefaultJustification,
  resolveJustification,
  type ResolvedJustification,
} from '../../engine/design/textJustify';
import { Popover, usePopover } from '../ui/Popover';
import './TextQuickBar.css';

const SINGLE_WORD_OPTS: ReadonlyArray<{ value: SingleWordAlign; label: string }> = [
  { value: 'left', label: 'Left' },
  { value: 'center', label: 'Center' },
  { value: 'right', label: 'Right' },
  { value: 'full', label: 'Full' },
];

export interface HistorySession {
  begin: () => void;
  finish: (changed: boolean) => void;
  cancel: (restore: () => void) => void;
}

/** Shared single-undo history session for a popover/section (reuses openHistoryGroup). */
export function useEditHistory(docId?: string): HistorySession {
  const grpRef = useRef<ReturnType<typeof openHistoryGroup> | null>(null);
  useEffect(() => () => { grpRef.current?.close(); grpRef.current = null; }, [docId]);
  return {
    begin: () => {
      if (!docId || grpRef.current) return;
      grpRef.current = openHistoryGroup(docId);
    },
    finish: (changed) => {
      const grp = grpRef.current;
      grpRef.current = null;
      if (!grp) return;
      if (changed) grp.close();
      else grp.revert();
    },
    cancel: (restore) => {
      const grp = grpRef.current;
      grpRef.current = null;
      if (grp) grp.revert();
      restore();
    },
  };
}

/** Controlled numeric cell with local draft while focused, no sibling clobbering, and true Escape revert. */
export function NumCell({
  label,
  value,
  min,
  max,
  step = 1,
  onFocusStart,
  onPreview,
  onCommit,
  onCancel,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onFocusStart?: () => void;
  onPreview?: (v: number) => void;
  onCommit: (v: number, changed: boolean) => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const focusedRef = useRef(false);
  const cancelledRef = useRef(false);
  const startValRef = useRef(value);
  const dirtyRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(null);
  }, [value]);

  const parseInRange = (raw: string): number | null => {
    const t = raw.trim();
    if (!t) return null;
    const n = Number(t);
    if (!Number.isFinite(n)) return null;
    return n >= min && n <= max ? n : null;
  };

  return (
    <input
      type="number"
      className="trb-just-num"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      value={draft ?? value}
      onFocus={() => {
        focusedRef.current = true;
        cancelledRef.current = false;
        dirtyRef.current = false;
        startValRef.current = value;
        setDraft(String(value));
        onFocusStart?.();
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const valid = parseInRange(raw);
        if (valid !== null) {
          if (valid !== startValRef.current) dirtyRef.current = true;
          onPreview?.(valid);
        }
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        if (cancelledRef.current) {
          cancelledRef.current = false;
          setDraft(null);
          return;
        }
        const t = e.target.value.trim();
        const n = t ? Number(t) : Number.NaN;
        const finalVal = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : startValRef.current;
        const changed = dirtyRef.current || finalVal !== startValRef.current;
        setDraft(null);
        onCommit(finalVal, changed);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          cancelledRef.current = true;
          focusedRef.current = false;
          dirtyRef.current = false;
          setDraft(null);
          onCancel?.();
          e.currentTarget.blur();
        }
      }}
    />
  );
}

type TripleKey = 'wordSpacing' | 'letterSpacing' | 'glyphScale';

/** Nested "Justification…" trigger + popover rendered inside the Align popover footer (zero toolbar shift). */
export function JustificationLink({
  docId,
  value,
  onChange,
}: {
  docId?: string;
  value?: TextJustification;
  onChange: (next: TextJustification | undefined, opts?: { record?: boolean }) => void;
}) {
  const pop = usePopover();
  const history = useEditHistory(docId);
  const [local, setLocal] = useState<ResolvedJustification>(() => resolveJustification(value));
  const snapshotRef = useRef<TextJustification | undefined>(value);
  const editingRef = useRef(false);

  useEffect(() => {
    if (!editingRef.current) setLocal(resolveJustification(value));
  }, [value]);

  const modified = !isDefaultJustification(value);

  const beginEdit = () => {
    if (!editingRef.current) {
      snapshotRef.current = value;
      editingRef.current = true;
      history.begin();
    }
  };

  // Preview writes raw triple without reordering siblings so typing "150" over "125" never clobbers min/opt.
  const previewTriple = (key: TripleKey, idx: 0 | 1 | 2, num: number) => {
    const triple: [number, number, number] = [...local[key]];
    triple[idx] = num;
    const next: ResolvedJustification = { ...local, [key]: triple };
    setLocal(next);
    onChange(next);
  };

  const commitTriple = (key: TripleKey, idx: 0 | 1 | 2, num: number, changed: boolean) => {
    const triple: [number, number, number] = [...local[key]];
    triple[idx] = num;
    const next = cleanJustification({ ...local, [key]: triple });
    editingRef.current = false;
    setLocal(resolveJustification(next));
    if (changed) onChange(next);
    history.finish(changed);
  };

  const cancelEdit = () => {
    editingRef.current = false;
    const prev = snapshotRef.current;
    setLocal(resolveJustification(prev));
    history.cancel(() => onChange(prev, { record: false }));
  };

  const renderRow = (label: string, name: string, key: TripleKey, min: number, max: number) => (
    <>
      <span className="trb-just-row-l">{label}</span>
      {(['Min', 'Opt', 'Max'] as const).map((col, i) => {
        const idx = i as 0 | 1 | 2;
        return (
          <NumCell
            key={col}
            label={`${name} ${col.toLowerCase()} (%)`}
            value={local[key][idx]}
            min={min}
            max={max}
            onFocusStart={beginEdit}
            onPreview={(v) => previewTriple(key, idx, v)}
            onCommit={(v, changed) => commitTriple(key, idx, v, changed)}
            onCancel={cancelEdit}
          />
        );
      })}
    </>
  );

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`trb-heading-opt trb-just-menu-btn${pop.open || modified ? ' is-on' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        onMouseDown={(e) => e.preventDefault()}
        onClick={pop.toggle}
      >
        <span className="trb-heading-label">Justification…</span>
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        width={284}
        align="start"
        placement="right-start"
        label="Justification"
      >
        <div className="trb-just-pop">
          <div className="trb-just-head">
            <span className="trb-just-title">Justification</span>
            {modified && (
              <button
                type="button"
                className="trb-just-reset"
                onClick={() => onChange(undefined)}
              >
                Reset
              </button>
            )}
          </div>

          <div className="trb-just-grid">
            <span className="trb-just-col-h" />
            <span className="trb-just-col-h">Min</span>
            <span className="trb-just-col-h">Opt</span>
            <span className="trb-just-col-h">Max</span>

            {renderRow('Word spacing (%)', 'Word spacing', 'wordSpacing', 0, 1000)}
            {renderRow('Letter spacing (%)', 'Letter spacing', 'letterSpacing', -50, 200)}
            {renderRow('Glyph scale (%)', 'Glyph scale', 'glyphScale', 10, 400)}
          </div>

          <div className="trb-just-row">
            <span className="trb-just-row-l">Single word</span>
            <div className="trb-just-seg" role="radiogroup" aria-label="Single word justification">
              {SINGLE_WORD_OPTS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={local.singleWord === opt.value}
                  className={local.singleWord === opt.value ? 'is-on' : ''}
                  onClick={() => onChange(cleanJustification({ ...local, singleWord: opt.value }))}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </Popover>
    </>
  );
}
