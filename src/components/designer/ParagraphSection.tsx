import { useEffect, useRef, useState } from 'react';
import type { TextParagraphStyle } from '../../engine/shapeSpec';
import {
  cleanParagraph,
  isDefaultParagraph,
  resolveParagraph,
  type ResolvedParagraph,
} from '../../engine/design/textJustify';
import { ChevronDown, ChevronRight } from '../ui/icons';
import { NumCell, useEditHistory } from './JustificationPopover';
import './TextQuickBar.css';

const PARA_FIELDS: ReadonlyArray<{
  key: keyof TextParagraphStyle;
  short: string;
  label: string;
  min: number;
  max: number;
}> = [
  { key: 'indentLeft', short: 'Left indent', label: 'Left indent (pt)', min: 0, max: 2000 },
  { key: 'indentRight', short: 'Right indent', label: 'Right indent (pt)', min: 0, max: 2000 },
  { key: 'firstLine', short: 'First line', label: 'First line indent (pt)', min: -2000, max: 2000 },
  { key: 'spaceBefore', short: 'Space before', label: 'Space before (pt)', min: 0, max: 2000 },
  { key: 'spaceAfter', short: 'Space after', label: 'Space after (pt)', min: 0, max: 2000 },
];

/** Collapsible paragraph indents & spacing section for PropertiesModule (collapsed by default when unmodified). */
export function ParagraphSection({
  docId,
  value,
  onChange,
}: {
  docId?: string;
  value?: TextParagraphStyle;
  onChange: (next: TextParagraphStyle | undefined, opts?: { record?: boolean }) => void;
}) {
  const modified = !isDefaultParagraph(value);
  const [open, setOpen] = useState(modified);
  const [local, setLocal] = useState<ResolvedParagraph>(() => resolveParagraph(value));
  const snapshotRef = useRef<TextParagraphStyle | undefined>(value);
  const editingRef = useRef(false);
  const history = useEditHistory(docId);

  useEffect(() => {
    if (!editingRef.current) setLocal(resolveParagraph(value));
  }, [value]);

  const beginEdit = () => {
    if (!editingRef.current) {
      snapshotRef.current = value;
      editingRef.current = true;
      history.begin();
    }
  };

  const previewField = (key: keyof TextParagraphStyle, num: number) => {
    const next = { ...local, [key]: num };
    setLocal(next);
    onChange(cleanParagraph(next));
  };

  const commitField = (key: keyof TextParagraphStyle, num: number, changed: boolean) => {
    const next = cleanParagraph({ ...local, [key]: num });
    editingRef.current = false;
    setLocal(resolveParagraph(next));
    if (changed) onChange(next);
    history.finish(changed);
  };

  const cancelEdit = () => {
    editingRef.current = false;
    const prev = snapshotRef.current;
    setLocal(resolveParagraph(prev));
    history.cancel(() => onChange(prev, { record: false }));
  };

  return (
    <section className="para-section" aria-label="Paragraph">
      <div className="para-head">
        <button
          type="button"
          className="para-toggle"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <span>Paragraph (pt)</span>
        </button>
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
      {open && (
        <div className="para-grid">
          {PARA_FIELDS.map((f) => (
            <label className="para-field" key={f.key}>
              <span>{f.short}</span>
              <NumCell
                label={f.label}
                value={local[f.key]}
                min={f.min}
                max={f.max}
                onFocusStart={beginEdit}
                onPreview={(v) => previewField(f.key, v)}
                onCommit={(v, changed) => commitField(f.key, v, changed)}
                onCancel={cancelEdit}
              />
            </label>
          ))}
        </div>
      )}
    </section>
  );
}
