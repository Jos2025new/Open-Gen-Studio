import { useDeferredValue, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, PenTool, Plus, RotateCcw, Upload } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';
import { InlineSlider, InlineToggle } from './InlineControls';
import type { DesignDoc } from '../../engine/types';
import { addTextLayer, patchLayer } from '../../engine/design/actions';
import { activeLayer } from '../../engine/design/doc';
import { activePageOf } from '../../engine/design/pages';
import { toast, useStore } from '../../store/store';
import { buildSpecimenSvg } from '../../engine/design/fonts/parametricOutline';
import { DEFAULT_FONT_PARAMS } from '../../engine/design/fonts/glyphModel';
import {
  compileParametricFont,
  downloadFontOtf,
  importFontBuffer,
  installParametricFontToOgs,
} from '../../engine/design/fonts/fontExport';
import { useTypeStudioStore } from './typeStudioStore';
import './ParametricStudios.css';

export function TypePanelModule({ sessionId, doc, visible = true }: { sessionId: string; doc: DesignDoc; visible?: boolean }) {
  const project = useTypeStudioStore((s) => s.project);
  const specimen = useTypeStudioStore((s) => s.specimen);
  const setProject = useTypeStudioStore((s) => s.setProject);
  const patchParams = useTypeStudioStore((s) => s.patchParams);
  const resetAxes = useTypeStudioStore((s) => s.resetAxes);
  const setSpecimen = useTypeStudioStore((s) => s.setSpecimen);
  const setCustomChars = useTypeStudioStore((s) => s.setCustomChars);

  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const sessionFonts = useStore((s) => s.sessions[sessionId]?.fonts);
  const library = useStore((s) => s.library);
  const installedFamilies = useMemo(() => {
    const names = new Set<string>();
    for (const f of sessionFonts ?? []) names.add(f.family);
    for (const item of library) for (const f of item.fonts ?? []) names.add(f.family);
    return [...names];
  }, [sessionFonts, library]);

  const deferredProject = useDeferredValue(project);
  const specimenSvg = useMemo(
    () => (visible ? buildSpecimenSvg(deferredProject, specimen) : { width: 1000, d: '' }),
    [visible, deferredProject, specimen],
  );

  const p = project.params;
  const anySkeleton = useMemo(() => Object.values(project.glyphs).some((g) => g.strokes.length > 0), [project.glyphs]);
  const contourOnly = !anySkeleton;
  const roundnessDisabled = contourOnly && Math.abs(p.weight - DEFAULT_FONT_PARAMS.weight) <= 2;
  const layer = activeLayer(doc);
  const canApplyToActive = Boolean(layer?.type === 'text' && !layer.locked);

  const onImportFont = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      setBusy(true);
      const imported = importFontBuffer(await file.arrayBuffer(), file.name.replace(/\.[^.]+$/, ''));
      setProject(imported);
      setCustomChars(Object.values(imported.glyphs).filter((g) => Boolean(g.contours?.length)).map((g) => g.char));
      toast(`Imported "${imported.familyName}".`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const applyFamilyToCanvas = (family: string) => {
    if (layer?.type === 'text' && !layer.locked) {
      patchLayer(sessionId, doc.id, layer.id, { fontFamily: family });
      toast(`Applied "${family}" to "${layer.name}".`);
      return;
    }
    const page = activePageOf(doc);
    addTextLayer(
      sessionId,
      doc.id,
      specimen.trim() || family,
      { x: Math.round(page.x + page.width * 0.1), y: Math.round(page.y + page.height * 0.4), width: Math.round(page.width * 0.8) },
      { fontFamily: family, fontSize: 56, fontWeight: 400, align: 'center' },
      `${family} Sample`,
    );
    toast(`Inserted sample text with "${family}".`);
  };

  const onInstall = async () => {
    try {
      setBusy(true);
      const { font } = await installParametricFontToOgs(project, sessionId, true);
      applyFamilyToCanvas(font.family);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setBusy(false);
    }
  };

  const onDownload = () => {
    try {
      downloadFontOtf(compileParametricFont(project), project.familyName);
      toast(`Downloaded "${project.familyName}.otf".`);
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  return (
    <div className="panel-extra-pad form-stack" data-testid="type-panel-module">
      <div className="pstudio-specimen">
        <svg viewBox={`0 0 ${specimenSvg.width} 1100`} aria-label="Parametric font preview">
          <path d={specimenSvg.d} fill="currentColor" fillRule="nonzero" />
        </svg>
      </div>

      <input
        className="pstudio-input"
        aria-label="Specimen text"
        value={specimen}
        placeholder="Preview text…"
        onChange={(e) => setSpecimen(e.target.value)}
      />

      <div className="pstudio-grid-2">
        <input
          className="pstudio-input"
          aria-label="Font family"
          value={project.familyName}
          placeholder="Family"
          onChange={(e) => setProject((prev) => ({ ...prev, familyName: e.target.value }))}
        />
        <input
          className="pstudio-input"
          aria-label="Font style"
          value={project.styleName}
          placeholder="Regular"
          onChange={(e) => setProject((prev) => ({ ...prev, styleName: e.target.value }))}
        />
      </div>

      <div className="pstudio-group">
        <div className="pstudio-group-head">
          <span className="pstudio-group-title">Parametric Axes</span>
          <IconButton icon={RotateCcw} label="Reset axes" size="sm" onClick={resetAxes} />
        </div>
        <InlineSlider label="Weight" value={p.weight} min={24} max={140} step={1} onChange={(v) => patchParams('weight', v)} />
        <InlineSlider label="Width" value={p.width} min={0.6} max={1.5} step={0.01} scale={100} unit="%" onChange={(v) => patchParams('width', v)} />
        <InlineSlider label="Slant" value={p.slant} min={-20} max={20} step={1} unit="°" onChange={(v) => patchParams('slant', v)} />
        <InlineSlider label="x-Height" value={p.xHeight} min={0.75} max={1.25} step={0.01} scale={100} unit="%" onChange={(v) => patchParams('xHeight', v)} />
        <InlineSlider label="Contrast" value={p.contrast} min={0} max={0.75} step={0.01} scale={100} unit="%" disabled={contourOnly} tip={contourOnly ? 'Applies to skeleton-drawn glyphs only' : undefined} onChange={(v) => patchParams('contrast', v)} />
        <InlineSlider label="Roundness" value={p.roundness} min={0} max={1} step={0.05} scale={100} unit="%" disabled={roundnessDisabled} tip={roundnessDisabled ? 'For imported contours, change Weight (≠ 64) to adjust Roundness' : undefined} onChange={(v) => patchParams('roundness', v)} />
        <InlineSlider label="Serifs" value={p.serifSize} min={0} max={1} step={0.05} scale={100} unit="%" disabled={contourOnly} tip={contourOnly ? 'Applies to skeleton-drawn glyphs only' : undefined} onChange={(v) => patchParams('serifSize', v)} />
        <InlineSlider label="Tracking" value={p.tracking} min={-60} max={140} step={2} onChange={(v) => patchParams('tracking', v)} />
        <InlineToggle label="Monospace" checked={p.monospace} onChange={(v) => patchParams('monospace', v)} />
        <InlineToggle label="Optical overshoot" checked={p.opticalOvershoot} onChange={(v) => patchParams('opticalOvershoot', v)} />
      </div>

      <input ref={fileRef} type="file" accept=".ttf,.otf" hidden onChange={(e) => void onImportFont(e)} />
      <div className="pstudio-grid-2">
        <Button size="sm" variant="primary" icon={Plus} disabled={busy} onClick={() => void onInstall()}>
          {canApplyToActive ? 'Install & Apply' : 'Install & Insert'}
        </Button>
        <Button size="sm" variant="secondary" icon={PenTool} onClick={() => window.dispatchEvent(new Event('ogs:designer-fonts'))}>
          Glyph Studio
        </Button>
      </div>
      <div className="pstudio-grid-2">
        <Button size="sm" variant="ghost" icon={Upload} disabled={busy} onClick={() => fileRef.current?.click()}>
          Import font
        </Button>
        <Button size="sm" variant="ghost" icon={Download} disabled={busy} onClick={onDownload}>
          Export .OTF
        </Button>
      </div>

      {installedFamilies.length > 0 && (
        <div className="pstudio-group">
          <div className="pstudio-group-head">
            <span className="pstudio-group-title">Installed Fonts ({installedFamilies.length})</span>
          </div>
          <div className="pstudio-row">
            {installedFamilies.map((fam) => (
              <Button key={fam} size="sm" variant="ghost" onClick={() => applyFamilyToCanvas(fam)}>
                {fam}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
