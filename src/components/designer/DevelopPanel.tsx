import { useRef, useState, useSyncExternalStore } from 'react';
import type { DesignDoc } from '../../engine/types';
import {
  getDevelopVersion,
  importDevelopSource,
  subscribeDevelop,
  updateDevelopSettings,
} from '../../engine/color/developEngine';
import { VIEW_TRANSFORMS, type ViewTransformId } from '../../engine/color/developTypes';
import { VIEW_TRANSFORM_CATALOG } from '../../engine/color/viewTransform';
import { toast } from '../../store/store';
import { SlidersHorizontal, Upload } from '../ui/icons';
import { Popover, usePopover } from '../ui/Popover';
import { Button } from '../ui/primitives';
import { InlineSelect, InlineSlider } from './InlineControls';

/* Non-destructive RAW / EXR Develop topbar popover in Designer (T5). */

export function DevelopPanel({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const pop = usePopover();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  useSyncExternalStore(subscribeDevelop, getDevelopVersion, getDevelopVersion);

  const activeLayerId = doc.activeLayerId ?? doc.layers.find((l) => l.type === 'raster' && l.develop)?.id ?? null;
  const layer = doc.layers.find((l) => l.id === activeLayerId);
  const record = layer?.type === 'raster' && layer.develop ? { layerId: layer.id, settings: layer.develop } : undefined;
  const s = record?.settings;

  const onUpload = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const ext = file.name.toLowerCase().endsWith('.exr') ? 'exr' : 'dng';
      const res = await importDevelopSource(sessionId, doc.id, bytes, { name: file.name, format: ext });
      toast(`Imported ${res.settings.sourceFormat.toUpperCase()} (${res.width}×${res.height})`, 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not import RAW/EXR file.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const patch = async (p: Parameters<typeof updateDevelopSettings>[3]) => {
    if (!record) return;
    setBusy(true);
    try {
      await updateDevelopSettings(sessionId, doc.id, record.layerId, p);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Develop update failed.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return <>
    <input
      ref={fileRef}
      type="file"
      accept=".dng,.exr"
      hidden
      onChange={(e) => {
        const f = e.currentTarget.files?.[0];
        e.currentTarget.value = '';
        void onUpload(f);
      }}
    />
    <Button
      ref={pop.ref}
      size="sm"
      variant={record ? 'primary' : 'ghost'}
      icon={SlidersHorizontal}
      aria-haspopup="dialog"
      aria-expanded={pop.open}
      aria-label="RAW / EXR Develop"
      data-testid="develop-panel-toggle"
      onClick={pop.toggle}
    >
      {s ? `Develop · ${VIEW_TRANSFORM_CATALOG[s.viewTransform].label.split(' ')[0]}` : 'Develop'}
    </Button>
    <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={330} label="RAW / EXR Develop">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <strong style={{ fontSize: 'var(--fs-sm)' }}>RAW / EXR Develop</strong>
          <Button size="sm" variant="ghost" icon={Upload} disabled={busy} onClick={() => fileRef.current?.click()}>
            Import DNG/EXR
          </Button>
        </div>

        {!s ? (
          <p className="muted" style={{ fontSize: 'var(--fs-xs)', margin: 0 }}>
            Import a DNG or OpenEXR to develop exposure (EV), white balance, highlights/shadows, contrast, and view transform non-destructively from its immutable SHA-256 source.
          </p>
        ) : <>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 'var(--fs-xs)' }}>
            <span className="muted">Source ({s.sourceFormat.toUpperCase()})</span>
            <code title={s.sourceHash}>{s.sourceHash.slice(0, 12)}…</code>
          </div>
          <InlineSlider label="Exposure" unit="EV" min={-5} max={5} step={0.1} value={s.exposureEv} onChange={(v) => void patch({ exposureEv: v })} />
          <InlineSlider label="Temp" unit="K" min={2000} max={12000} step={50} value={s.temperatureK} onChange={(v) => void patch({ temperatureK: v })} />
          <InlineSlider label="Tint" min={-100} max={100} step={1} value={s.tint} onChange={(v) => void patch({ tint: v })} />
          <InlineSlider label="Highlights" min={-100} max={100} step={1} value={s.highlights} onChange={(v) => void patch({ highlights: v })} />
          <InlineSlider label="Shadows" min={-100} max={100} step={1} value={s.shadows} onChange={(v) => void patch({ shadows: v })} />
          <InlineSlider label="Contrast" min={-100} max={100} step={1} value={s.contrast} onChange={(v) => void patch({ contrast: v })} />
          <InlineSelect
            label="View transform"
            value={s.viewTransform}
            options={VIEW_TRANSFORMS.map((id) => ({ value: id, label: VIEW_TRANSFORM_CATALOG[id].label }))}
            onChange={(v) => void patch({ viewTransform: v as ViewTransformId })}
          />
          <p className="muted" style={{ fontSize: 'var(--fs-xs)', margin: 0 }}>
            {VIEW_TRANSFORM_CATALOG[s.viewTransform].version}
          </p>
        </>}
      </div>
    </Popover>
  </>;
}
