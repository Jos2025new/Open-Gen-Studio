import { useDeferredValue, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Plus, RotateCcw, Upload, X } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';
import { InlineSlider, InlineToggle } from './InlineControls';
import { toast } from '../../store/store';
import { addTextLayer } from '../../engine/design/actions';
import { getDoc } from '../../engine/design/docActions';
import { activePageOf } from '../../engine/design/pages';
import {
  createDefaultFontProject,
  DEFAULT_FONT_PARAMS,
  GLYPH_ORDER,
  type FontParams,
  type FontProject,
  type GlyphDef,
} from '../../engine/design/fonts/glyphModel';
import { buildSpecimenSvg } from '../../engine/design/fonts/parametricOutline';
import { compileParametricFont, downloadFontOtf, importFontBuffer, installParametricFontToOgs } from '../../engine/design/fonts/fontExport';
import { traceImageFileToGlyphs } from '../../engine/design/fonts/imageToGlyphs';
import { GlyphCanvasEditor } from './GlyphCanvasEditor';
import './NewDocumentDialog.css';
import './ParametricStudios.css';

interface FontStudioModalProps {
  sessionId: string;
  docId: string;
  onClose: () => void;
}

export function FontStudioModal({ sessionId, docId, onClose }: FontStudioModalProps) {
  const [project, setProject] = useState<FontProject>(() => createDefaultFontProject('Parametric Sans'));
  const [activeChar, setActiveChar] = useState('A');
  const [specimen, setSpecimen] = useState('Open Gen Studio 0123');
  const [showGuides, setShowGuides] = useState(true);
  const [saveToLibrary, setSaveToLibrary] = useState(true);
  const [insertSample, setInsertSample] = useState(true);
  const [traceChars, setTraceChars] = useState('A');
  const [traceThreshold, setTraceThreshold] = useState(160);
  const [traceInvert, setTraceInvert] = useState(false);
  const [busy, setBusy] = useState(false);
  const [customChars, setCustomChars] = useState<Set<string>>(() => new Set());

  const fontInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  const activeGlyph: GlyphDef = project.glyphs[activeChar] ?? {
    char: activeChar,
    unicode: activeChar.charCodeAt(0),
    name: activeChar,
    advanceWidth: 560,
    strokes: [],
    isLowercase: activeChar >= 'a' && activeChar <= 'z',
  };

  const patchParams = <K extends keyof FontParams>(k: K, v: FontParams[K]) =>
    setProject((prev) => ({ ...prev, params: { ...prev.params, [k]: v } }));

  const onUpdateGlyph = (next: GlyphDef) => {
    setProject((prev) => ({ ...prev, glyphs: { ...prev.glyphs, [next.char]: next } }));
    setCustomChars((prev) => new Set(prev).add(next.char));
  };

  const onResetGlyph = () => {
    const fresh = createDefaultFontProject(project.familyName).glyphs[activeChar];
    if (fresh) {
      setProject((prev) => ({ ...prev, glyphs: { ...prev.glyphs, [activeChar]: fresh } }));
      setCustomChars((prev) => {
        const next = new Set(prev);
        next.delete(activeChar);
        return next;
      });
    }
  };

  const onAttachFont = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      setBusy(true);
      const buf = await file.arrayBuffer();
      const imported = importFontBuffer(buf, file.name.replace(/\.[^.]+$/, ''));
      setProject(imported);
      const importedSet = new Set(Object.values(imported.glyphs).filter((g) => Boolean(g.contours?.length)).map((g) => g.char));
      setCustomChars(importedSet);
      toast(`Imported "${imported.familyName}" — adjust any axis to remix all glyphs.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const onAttachImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      setBusy(true);
      const chars = traceChars.trim() || activeChar;
      const res = await traceImageFileToGlyphs(file, { threshold: traceThreshold, invert: traceInvert, chars });
      if (res.glyphs.length === 0) {
        toast('No ink shapes detected in image. Try adjusting threshold or invert.', 'error');
        return;
      }
      setProject((prev) => {
        const nextGlyphs = { ...prev.glyphs };
        for (const g of res.glyphs) nextGlyphs[g.char] = g;
        return { ...prev, glyphs: nextGlyphs };
      });
      setCustomChars((prev) => {
        const next = new Set(prev);
        for (const g of res.glyphs) next.add(g.char);
        return next;
      });
      setActiveChar(res.glyphs[0].char);
      toast(`Vectorized ${res.glyphs.length} glyph${res.glyphs.length === 1 ? '' : 's'} from image.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const deferredProject = useDeferredValue(project);
  const specimenSvg = useMemo(() => buildSpecimenSvg(deferredProject, specimen), [deferredProject, specimen]);

  const onDownloadOtf = () => {
    try {
      const bytes = compileParametricFont(project);
      downloadFontOtf(bytes, project.familyName);
      toast(`Downloaded "${project.familyName}.otf".`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const onInstallFont = async () => {
    try {
      setBusy(true);
      const { font } = await installParametricFontToOgs(project, sessionId, saveToLibrary);
      if (insertSample && specimen.trim()) {
        const doc = getDoc(sessionId, docId);
        if (doc) {
          const page = activePageOf(doc);
          addTextLayer(
            sessionId,
            docId,
            specimen.trim(),
            { x: Math.round(page.x + page.width * 0.1), y: Math.round(page.y + page.height * 0.4), width: Math.round(page.width * 0.8) },
            { fontFamily: font.family, fontSize: 56, fontWeight: 400, align: 'center' },
            `${font.family} Sample`,
          );
        }
      }
      toast(`Font "${font.family}" installed in Designer${saveToLibrary ? ' & Library' : ''}.`);
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const p = project.params;
  const activeIsContourOnly = Boolean(activeGlyph.contours?.length && activeGlyph.strokes.length === 0);
  const anySkeletonGlyph = useMemo(
    () => Object.values(project.glyphs).some((g) => g.strokes.length > 0),
    [project.glyphs],
  );
  const contourOnlyMode = activeIsContourOnly && !anySkeletonGlyph;

  return (
    <div className="pstudio-dialog">
      <div className="new-doc-head">
        <div className="pstudio-title-group">
          <span className="pstudio-title">Type Studio</span>
          <span className="pstudio-sub">OpenType (.OTF) parametric editor</span>
        </div>
        <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
      </div>

      <div className="pstudio-body">
        <div className="pstudio-controls">
          <div className="pstudio-group">
            <div className="pstudio-group-head">
              <span className="pstudio-group-title">Source</span>
            </div>
            <input ref={fontInputRef} type="file" accept=".ttf,.otf" hidden onChange={(e) => void onAttachFont(e)} />
            <input ref={imgInputRef} type="file" accept="image/*" hidden onChange={(e) => void onAttachImage(e)} />
            <div className="pstudio-grid-2">
              <Button size="sm" variant="secondary" icon={Upload} disabled={busy} onClick={() => fontInputRef.current?.click()}>
                Font .TTF/.OTF
              </Button>
              <Button size="sm" variant="secondary" icon={Upload} disabled={busy} onClick={() => imgInputRef.current?.click()}>
                Trace image
              </Button>
            </div>
            <div className="pstudio-grid-2">
              <input className="pstudio-input" aria-label="Target characters for image trace" placeholder="Chars (A or ABC)" value={traceChars} onChange={(e) => setTraceChars(e.target.value)} />
              <InlineSlider label="Thresh" value={traceThreshold} min={40} max={230} step={1} onChange={setTraceThreshold} />
            </div>
            <InlineToggle label="Invert image" checked={traceInvert} onChange={setTraceInvert} />
          </div>

          <div className="pstudio-group">
            <div className="pstudio-group-head">
              <span className="pstudio-group-title">Identity</span>
            </div>
            <div className="pstudio-grid-2">
              <input className="pstudio-input" aria-label="Font family name" value={project.familyName} placeholder="Family name" onChange={(e) => setProject((prev) => ({ ...prev, familyName: e.target.value }))} />
              <input className="pstudio-input" aria-label="Style name" value={project.styleName} placeholder="Regular" onChange={(e) => setProject((prev) => ({ ...prev, styleName: e.target.value }))} />
            </div>
          </div>

          <div className="pstudio-group">
            <div className="pstudio-group-head">
              <span className="pstudio-group-title">Global Axes</span>
              <IconButton icon={RotateCcw} label="Reset axes" size="sm" onClick={() => setProject((prev) => ({ ...prev, params: { ...DEFAULT_FONT_PARAMS } }))} />
            </div>
            <InlineSlider label="Weight" value={p.weight} min={24} max={140} step={1} onChange={(v) => patchParams('weight', v)} />
            <InlineSlider label="Width" value={p.width} min={0.6} max={1.5} step={0.01} scale={100} unit="%" onChange={(v) => patchParams('width', v)} />
            <InlineSlider label="Slant" value={p.slant} min={-20} max={20} step={1} unit="°" onChange={(v) => patchParams('slant', v)} />
            <InlineSlider label="x-Height" value={p.xHeight} min={0.75} max={1.25} step={0.01} scale={100} unit="%" onChange={(v) => patchParams('xHeight', v)} />
            <InlineSlider label="Contrast" value={p.contrast} min={0} max={0.75} step={0.01} scale={100} unit="%" disabled={contourOnlyMode} tip={contourOnlyMode ? 'Applies to skeleton-drawn glyphs only' : undefined} onChange={(v) => patchParams('contrast', v)} />
            <InlineSlider label="Roundness" value={p.roundness} min={0} max={1} step={0.05} scale={100} unit="%" tip={activeIsContourOnly ? 'For imported contours, applies when Weight ≠ 64' : undefined} onChange={(v) => patchParams('roundness', v)} />
            <InlineSlider label="Serifs" value={p.serifSize} min={0} max={1} step={0.05} scale={100} unit="%" disabled={contourOnlyMode} tip={contourOnlyMode ? 'Applies to skeleton-drawn glyphs only' : undefined} onChange={(v) => patchParams('serifSize', v)} />
            <InlineSlider label="Tracking" value={p.tracking} min={-60} max={140} step={2} onChange={(v) => patchParams('tracking', v)} />
          </div>

          <div className="pstudio-group">
            <InlineToggle label="Monospace" checked={p.monospace} onChange={(v) => patchParams('monospace', v)} />
            <InlineToggle label="Optical overshoot" checked={p.opticalOvershoot} onChange={(v) => patchParams('opticalOvershoot', v)} />
            <InlineToggle label="Show guides" checked={showGuides} onChange={setShowGuides} />
            <InlineToggle label="Save to Library" checked={saveToLibrary} onChange={setSaveToLibrary} />
            <InlineToggle label="Insert sample on canvas" checked={insertSample} onChange={setInsertSample} />
          </div>
        </div>

        <div className="pstudio-stage">
          <div className="pstudio-group">
            <div className="pstudio-group-head">
              <span className="pstudio-group-title">Live Specimen</span>
            </div>
            <input className="pstudio-input" aria-label="Live specimen preview text" value={specimen} placeholder="Type to preview all glyphs…" onChange={(e) => setSpecimen(e.target.value)} />
            <div className="pstudio-specimen">
              <svg viewBox={`0 0 ${specimenSvg.width} 1100`} aria-label="Font specimen preview">
                <path d={specimenSvg.d} fill="currentColor" fillRule="nonzero" />
              </svg>
            </div>
          </div>

          <GlyphCanvasEditor
            glyph={activeGlyph}
            params={p}
            showGuides={showGuides}
            onChangeGlyph={onUpdateGlyph}
            onResetGlyph={onResetGlyph}
          />

          <div className="pstudio-group">
            <div className="pstudio-group-head">
              <span className="pstudio-group-title">Glyphs ({GLYPH_ORDER.length})</span>
            </div>
            <div className="pstudio-glyph-grid" role="listbox" aria-label="Glyph selector">
              {GLYPH_ORDER.split('').map((ch) => (
                <button
                  key={ch}
                  type="button"
                  role="option"
                  aria-selected={ch === activeChar}
                  className={`pstudio-glyph-cell${ch === activeChar ? ' is-active' : ''}${customChars.has(ch) ? ' is-custom' : ''}`}
                  onClick={() => { setActiveChar(ch); setTraceChars(ch); }}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="pstudio-foot">
        <Button size="sm" variant="ghost" icon={Download} disabled={busy} onClick={onDownloadOtf}>
          Download .OTF
        </Button>
        <div className="pstudio-row">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" icon={Plus} disabled={busy} onClick={() => void onInstallFont()}>
            Install Font in Designer
          </Button>
        </div>
      </div>
    </div>
  );
}
