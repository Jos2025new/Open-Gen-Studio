import { useEffect, useState } from 'react';
import type { SingleWordAlign, TextJustification, TextParagraphStyle } from '../../engine/shapeSpec';
import {
  cleanJustification,
  cleanParagraph,
  isDefaultJustification,
  isDefaultParagraph,
  resolveJustification,
  resolveParagraph,
} from '../../engine/design/textJustify';
import { Popover, usePopover } from '../ui/Popover';
import './TextQuickBar.css';

const SINGLE_WORD_OPTS: ReadonlyArray<{ value: SingleWordAlign; label: string }> = [
  { value: 'left', label: 'Izq' },
  { value: 'center', label: 'Centro' },
  { value: 'right', label: 'Der' },
  { value: 'full', label: 'Todo' },
];

function NumCell({
  label,
  value,
  min,
  max,
  step = 1,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => { setDraft(null); }, [value]);

  const parseAndApply = (raw: string, clampFinal: boolean) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return;
    if (clampFinal || (n >= min && n <= max)) {
      onCommit(Math.max(min, Math.min(max, n)));
    }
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
      onChange={(e) => {
        setDraft(e.target.value);
        parseAndApply(e.target.value, false);
      }}
      onBlur={(e) => {
        parseAndApply(e.target.value, true);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); e.currentTarget.blur(); }
      }}
    />
  );
}

/** Discreet "Justificación…" link + compact Illustrator-style popover (live preview, undoable). */
export function JustificationLink({
  value,
  onChange,
  onAutoLeading,
}: {
  value?: TextJustification;
  onChange: (next: TextJustification | undefined, extra?: { lineHeight?: number }) => void;
  onAutoLeading?: boolean;
}) {
  const pop = usePopover();
  const cur = resolveJustification(value);
  const modified = !isDefaultJustification(value);

  const setTriple = (
    key: 'wordSpacing' | 'letterSpacing' | 'glyphScale',
    idx: 0 | 1 | 2,
    num: number,
  ) => {
    const triple: [number, number, number] = [...cur[key]];
    triple[idx] = num;
    const next = cleanJustification({ ...cur, [key]: triple });
    onChange(next);
  };

  return (
    <>
      <button
        ref={pop.ref}
        type="button"
        className={`trb-just-link${pop.open || modified ? ' is-on' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={pop.open}
        data-tip="Ajustes de justificación"
        onMouseDown={(e) => e.preventDefault()}
        onClick={pop.toggle}
      >
        Justificación…
      </button>
      <Popover
        open={pop.open}
        anchor={pop.ref}
        onClose={pop.close}
        width={292}
        align="start"
        placement="top-start"
        label="Justificación"
      >
        <div className="trb-just-pop">
          <div className="trb-just-head">
            <span className="trb-just-title">Justificación</span>
            {modified && (
              <button
                type="button"
                className="trb-just-reset"
                onClick={() => onChange(undefined)}
              >
                Restablecer
              </button>
            )}
          </div>

          <div className="trb-just-grid">
            <span className="trb-just-col-h" />
            <span className="trb-just-col-h">Mín.</span>
            <span className="trb-just-col-h">Ópt.</span>
            <span className="trb-just-col-h">Máx.</span>

            <span className="trb-just-row-l">Palabras (%)</span>
            <NumCell label="Espacio entre palabras mínimo (%)" value={cur.wordSpacing[0]} min={0} max={1000} onCommit={(v) => setTriple('wordSpacing', 0, v)} />
            <NumCell label="Espacio entre palabras óptimo (%)" value={cur.wordSpacing[1]} min={0} max={1000} onCommit={(v) => setTriple('wordSpacing', 1, v)} />
            <NumCell label="Espacio entre palabras máximo (%)" value={cur.wordSpacing[2]} min={0} max={1000} onCommit={(v) => setTriple('wordSpacing', 2, v)} />

            <span className="trb-just-row-l">Letras (%)</span>
            <NumCell label="Espacio entre letras mínimo (%)" value={cur.letterSpacing[0]} min={-50} max={200} onCommit={(v) => setTriple('letterSpacing', 0, v)} />
            <NumCell label="Espacio entre letras óptimo (%)" value={cur.letterSpacing[1]} min={-50} max={200} onCommit={(v) => setTriple('letterSpacing', 1, v)} />
            <NumCell label="Espacio entre letras máximo (%)" value={cur.letterSpacing[2]} min={-50} max={200} onCommit={(v) => setTriple('letterSpacing', 2, v)} />

            <span className="trb-just-row-l">Glifo (%)</span>
            <NumCell label="Escala de glifo mínima (%)" value={cur.glyphScale[0]} min={10} max={400} onCommit={(v) => setTriple('glyphScale', 0, v)} />
            <NumCell label="Escala de glifo óptima (%)" value={cur.glyphScale[1]} min={10} max={400} onCommit={(v) => setTriple('glyphScale', 1, v)} />
            <NumCell label="Escala de glifo máxima (%)" value={cur.glyphScale[2]} min={10} max={400} onCommit={(v) => setTriple('glyphScale', 2, v)} />
          </div>

          <div className="trb-just-row">
            <span className="trb-just-row-l">Interlineado auto. (%)</span>
            <NumCell
              label="Interlineado automático (%)"
              value={cur.autoLeading}
              min={50}
              max={500}
              onCommit={(v) => {
                const next = cleanJustification({ ...cur, autoLeading: v });
                onChange(next, onAutoLeading ? { lineHeight: Math.round(v) / 100 } : undefined);
              }}
            />
          </div>

          <div className="trb-just-row">
            <span className="trb-just-row-l">Palabra única</span>
            <div className="trb-just-seg" role="radiogroup" aria-label="Justificación de palabra única">
              {SINGLE_WORD_OPTS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="radio"
                  aria-checked={cur.singleWord === opt.value}
                  className={cur.singleWord === opt.value ? 'is-on' : ''}
                  onClick={() => onChange(cleanJustification({ ...cur, singleWord: opt.value }))}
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

/** Paragraph indents & spacing section for PropertiesModule (shown only when a text layer is selected). */
export function ParagraphSection({
  value,
  onChange,
}: {
  value?: TextParagraphStyle;
  onChange: (next: TextParagraphStyle | undefined) => void;
}) {
  const cur = resolveParagraph(value);
  const modified = !isDefaultParagraph(value);

  const setField = (key: keyof TextParagraphStyle, num: number) => {
    onChange(cleanParagraph({ ...cur, [key]: num }));
  };

  return (
    <section className="para-section" aria-label="Párrafo">
      <div className="para-head">
        <h3>Párrafo (pt)</h3>
        {modified && (
          <button
            type="button"
            className="trb-just-reset"
            onClick={() => onChange(undefined)}
          >
            Restablecer
          </button>
        )}
      </div>
      <div className="para-grid">
        <label className="para-field">
          <span>Sangría izq.</span>
          <NumCell label="Sangría izquierda (pt)" value={cur.indentLeft} min={0} max={2000} step={1} onCommit={(v) => setField('indentLeft', v)} />
        </label>
        <label className="para-field">
          <span>Sangría der.</span>
          <NumCell label="Sangría derecha (pt)" value={cur.indentRight} min={0} max={2000} step={1} onCommit={(v) => setField('indentRight', v)} />
        </label>
        <label className="para-field">
          <span>Primera línea</span>
          <NumCell label="Sangría de primera línea (pt)" value={cur.firstLine} min={-2000} max={2000} step={1} onCommit={(v) => setField('firstLine', v)} />
        </label>
        <label className="para-field">
          <span>Espacio antes</span>
          <NumCell label="Espacio antes (pt)" value={cur.spaceBefore} min={0} max={2000} step={1} onCommit={(v) => setField('spaceBefore', v)} />
        </label>
        <label className="para-field">
          <span>Espacio después</span>
          <NumCell label="Espacio después (pt)" value={cur.spaceAfter} min={0} max={2000} step={1} onCommit={(v) => setField('spaceAfter', v)} />
        </label>
      </div>
    </section>
  );
}
