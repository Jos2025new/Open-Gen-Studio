import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Plus, RotateCcw, Upload, X } from '../ui/icons';
import { Button } from '../ui/primitives';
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
import { buildGlyphOutline, contoursToSvgPath } from '../../engine/design/fonts/parametricOutline';
import { compileParametricFont, downloadFontOtf, importFontBuffer, installParametricFontToOgs } from '../../engine/design/fonts/fontExport';
import { traceImageFileToGlyphs } from '../../engine/design/fonts/imageToGlyphs';
import { GlyphCanvasEditor } from './GlyphCanvasEditor';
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
      setCustomChars(new Set(Object.keys(imported.glyphs)));
      toast(`Imported "${imported.familyName}" — drag any slider to remix all glyphs.`);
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

  const specimenSvg = useMemo(() => {
    const text = specimen || 'Abc 123';
    let cursorX = 40;
    const paths: string[] = [];
    for (const ch of text) {
      if (ch === ' ') {
        const sp = project.glyphs[' '];
        cursorX += Math.max(140, Math.round((project.params.monospace ? 600 : (sp?.advanceWidth ?? 280) * project.params.width) + project.params.tracking));
        continue;
      }
      const g = project.glyphs[ch];
      if (!g) {
        cursorX += 320;
        continue;
      }
      const built = buildGlyphOutline(g, project.params);
      const d = contoursToSvgPath(built.contours, 850, cursorX, 1);
      if (d) paths.push(d);
      cursorX += built.advanceWidth;
    }
    const width = Math.max(600, cursorX + 60);
    return { width, d: paths.join(' ') };
  }, [specimen, project]);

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

  return (
    <div className="pstudio-dialog">
      <div className="pstudio-head">
        <div>
          <div className="pstudio-head-title">Parametric Type Studio</div>
          <div className="pstudio-head-sub">Adjuntar · Dibujar · Diseñar · Derivar » Generar (.OTF OpenType)</div>
        </div>
        <Button size="sm" variant="ghost" aria-label="Close" onClick={onClose}><X size={15} /></Button>
      </div>

      <div className="pstudio-body">
        <div className="pstudio-controls">
          <div className="pstudio-section">
            <div className="pstudio-section-title">1. Adjuntar · Fuente o Imagen</div>
            <input ref={fontInputRef} type="file" accept=".ttf,.otf" hidden onChange={(e) => void onAttachFont(e)} />
            <input ref={imgInputRef} type="file" accept="image/*" hidden onChange={(e) => void onAttachImage(e)} />
            <div className="pstudio-grid-2">
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => fontInputRef.current?.click()}>
                <Upload size={13} /> Import .TTF/.OTF
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => imgInputRef.current?.click()}>
                <Upload size={13} /> Trace image
              </Button>
            </div>
            <div className="pstudio-grid-2">
              <input
                className="pstudio-input"
                aria-label="Target characters for image trace"
                placeholder="Trace chars (e.g. A or ABC)"
                value={traceChars}
                onChange={(e) => setTraceChars(e.target.value)}
              />
              <label className="pstudio-check">
                <input type="checkbox" checked={traceInvert} onChange={(e) => setTraceInvert(e.target.checked)} />
                Invert image
              </label>
            </div>
            <label className="pstudio-slider-row">
              <span>Threshold</span>
              <input type="range" min={40} max={230} value={traceThreshold} onChange={(e) => setTraceThreshold(Number(e.target.value))} />
              <span className="pstudio-slider-val">{traceThreshold}</span>
            </label>
          </div>

          <div className="pstudio-section">
            <div className="pstudio-section-title">2. Diseñar · Identidad</div>
            <div className="pstudio-grid-2">
              <input className="pstudio-input" aria-label="Font family name" value={project.familyName} placeholder="Family name" onChange={(e) => setProject((prev) => ({ ...prev, familyName: e.target.value }))} />
              <input className="pstudio-input" aria-label="Style name" value={project.styleName} placeholder="Regular" onChange={(e) => setProject((prev) => ({ ...prev, styleName: e.target.value }))} />
            </div>
          </div>

          <div className="pstudio-section">
            <div className="pstudio-row" style={{ justifyContent: 'space-between' }}>
              <div className="pstudio-section-title">3. Derivar · Ejes globales</div>
              <Button size="sm" variant="ghost" onClick={() => setProject((prev) => ({ ...prev, params: { ...DEFAULT_FONT_PARAMS } }))}>
                <RotateCcw size={12} /> Reset
              </Button>
            </div>
            <label className="pstudio-slider-row">
              <span>Weight (wght)</span>
              <input type="range" min={24} max={140} value={p.weight} onChange={(e) => patchParams('weight', Number(e.target.value))} />
              <span className="pstudio-slider-val">{p.weight}</span>
            </label>
            <label className="pstudio-slider-row">
              <span>Width (wdth)</span>
              <input type="range" min={60} max={150} value={Math.round(p.width * 100)} onChange={(e) => patchParams('width', Number(e.target.value) / 100)} />
              <span className="pstudio-slider-val">{Math.round(p.width * 100)}%</span>
            </label>
            <label className="pstudio-slider-row">
              <span>Slant (slnt)</span>
              <input type="range" min={-20} max={20} value={p.slant} onChange={(e) => patchParams('slant', Number(e.target.value))} />
              <span className="pstudio-slider-val">{p.slant}°</span>
            </label>
            <label className="pstudio-slider-row">
              <span>x-Height</span>
              <input type="range" min={75} max={125} value={Math.round(p.xHeight * 100)} onChange={(e) => patchParams('xHeight', Number(e.target.value) / 100)} />
              <span className="pstudio-slider-val">{Math.round(p.xHeight * 100)}%</span>
            </label>
            <label className="pstudio-slider-row">
              <span>Contrast</span>
              <input type="range" min={0} max={75} value={Math.round(p.contrast * 100)} onChange={(e) => patchParams('contrast', Number(e.target.value) / 100)} />
              <span className="pstudio-slider-val">{Math.round(p.contrast * 100)}%</span>
            </label>
            <label className="pstudio-slider-row">
              <span>Roundness</span>
              <input type="range" min={0} max={100} value={Math.round(p.roundness * 100)} onChange={(e) => patchParams('roundness', Number(e.target.value) / 100)} />
              <span className="pstudio-slider-val">{Math.round(p.roundness * 100)}%</span>
            </label>
            <label className="pstudio-slider-row">
              <span>Serifs</span>
              <input type="range" min={0} max={100} value={Math.round(p.serifSize * 100)} onChange={(e) => patchParams('serifSize', Number(e.target.value) / 100)} />
              <span className="pstudio-slider-val">{Math.round(p.serifSize * 100)}%</span>
            </label>
            <label className="pstudio-slider-row">
              <span>Tracking</span>
              <input type="range" min={-60} max={140} value={p.tracking} onChange={(e) => patchParams('tracking', Number(e.target.value))} />
              <span className="pstudio-slider-val">{p.tracking}</span>
            </label>
            <div className="pstudio-grid-2">
              <label className="pstudio-check">
                <input type="checkbox" checked={p.monospace} onChange={(e) => patchParams('monospace', e.target.checked)} />
                Monospace
              </label>
              <label className="pstudio-check">
                <input type="checkbox" checked={p.opticalOvershoot} onChange={(e) => patchParams('opticalOvershoot', e.target.checked)} />
                Optical overshoot
              </label>
              <label className="pstudio-check">
                <input type="checkbox" checked={showGuides} onChange={(e) => setShowGuides(e.target.checked)} />
                Show guides
              </label>
              <label className="pstudio-check">
                <input type="checkbox" checked={saveToLibrary} onChange={(e) => setSaveToLibrary(e.target.checked)} />
                Save to Library
              </label>
            </div>
            <label className="pstudio-check">
              <input type="checkbox" checked={insertSample} onChange={(e) => setInsertSample(e.target.checked)} />
              Insert specimen text layer on canvas
            </label>
          </div>
        </div>

        <div className="pstudio-stage">
          <div className="pstudio-section">
            <div className="pstudio-section-title">Vista previa global (todas las letras cambian juntas)</div>
            <input
              className="pstudio-input"
              aria-label="Live specimen preview text"
              value={specimen}
              placeholder="Type to preview all glyphs live…"
              onChange={(e) => setSpecimen(e.target.value)}
            />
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

          <div className="pstudio-section">
            <div className="pstudio-section-title">Glifos ({GLYPH_ORDER.length})</div>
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
        <Button size="sm" variant="ghost" disabled={busy} onClick={onDownloadOtf}>
          <Download size={14} /> Download .OTF
        </Button>
        <div className="pstudio-row">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void onInstallFont()}>
            <Plus size={14} /> Install Font in Designer
          </Button>
        </div>
      </div>
    </div>
  );
}
