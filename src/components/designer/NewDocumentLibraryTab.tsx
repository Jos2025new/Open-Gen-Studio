import { useMemo, useState } from 'react';
import { placeAsset } from '../../engine/design/actions';
import { MAX_SIDE } from '../../engine/design/canvasSize';
import { createConfiguredDoc } from '../../engine/design/createConfiguredDoc';
import { newDocFromTemplate } from '../../engine/libraryTemplate';
import { libraryToDesigner } from '../../engine/libraryVersions';
import type { Asset, Subject } from '../../engine/types';
import { isListed } from '../../lib/assetFilter';
import { setUi, toast, useStore } from '../../store/store';
import { TemplateThumb } from '../gallery/EntryThumb';
import { KIT_META } from '../gallery/newKit';
import { AssetMedia } from '../ui/AssetMedia';

type LibraryFilter = 'all' | 'images' | 'templates' | 'kits';

const FILTERS: ReadonlyArray<{ id: LibraryFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'images', label: 'Images' },
  { id: 'templates', label: 'Templates' },
  { id: 'kits', label: 'Kits' },
];

type LibraryEntry =
  | { kind: 'image'; id: string; at: number; asset: Asset }
  | { kind: 'template'; id: string; at: number; subject: Subject }
  | { kind: 'kit'; id: string; at: number; subject: Subject };

export function NewDocumentLibraryTab({
  sessionId,
  background,
  colorTag,
  onClose,
}: {
  sessionId: string;
  background: string | null;
  colorTag: string;
  onClose: () => void;
}) {
  const assets = useStore((s) => s.assets);
  const library = useStore((s) => s.library);
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [busy, setBusy] = useState(false);

  const entries = useMemo<LibraryEntry[]>(() => {
    const out: LibraryEntry[] = [];
    if (filter === 'all' || filter === 'images') {
      for (const a of Object.values(assets)) {
        if (a.kind === 'image' && isListed(a)) {
          out.push({ kind: 'image', id: `img:${a.id}`, at: a.createdAt ?? 0, asset: a });
        }
      }
    }
    if (filter === 'all' || filter === 'templates') {
      for (const s of library) {
        if (s.template) out.push({ kind: 'template', id: `tpl:${s.id}`, at: s.versions?.at(-1)?.at ?? 0, subject: s });
      }
    }
    if (filter === 'all' || filter === 'kits') {
      for (const s of library) {
        if (!s.template && (s.kind === 'moodboard' || s.kind === 'design-system' || s.kind === 'brand-kit')) {
          out.push({ kind: 'kit', id: `kit:${s.id}`, at: s.versions?.at(-1)?.at ?? 0, subject: s });
        }
      }
    }
    return out.sort((a, b) => b.at - a.at).slice(0, 48);
  }, [assets, library, filter]);

  const openEntry = async (entry: LibraryEntry) => {
    if (busy) return;
    setBusy(true);
    try {
      if (entry.kind === 'image') {
        const a = entry.asset;
        const w = a.width && a.width > 0 ? Math.min(MAX_SIDE, Math.round(a.width)) : 1080;
        const h = a.height && a.height > 0 ? Math.min(MAX_SIDE, Math.round(a.height)) : 1080;
        const doc = createConfiguredDoc(sessionId, {
          name: a.name?.replace(/\.[^.]+$/, '') || 'Image',
          width: w,
          height: h,
          background,
          colorTag: colorTag || undefined,
        });
        await placeAsset(sessionId, doc.id, a.id, 'base', a.name);
        onClose();
        return;
      }
      if (entry.kind === 'template') {
        await newDocFromTemplate(sessionId, entry.subject.id);
        onClose();
        return;
      }
      const sub = entry.subject;
      if (sub.kind === 'moodboard') {
        await libraryToDesigner(sessionId, sub.id);
      } else {
        setUi({ panel: 'gallery', libraryKitId: sub.id });
      }
      onClose();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="new-doc-lib-wrap">
      <div className="new-doc-lib-filters" role="group" aria-label="Filter library by type">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            className={`new-doc-chip-btn ${filter === f.id ? 'is-active' : ''}`}
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {entries.length === 0 ? (
        <div className="new-doc-empty-tab">
          {filter === 'all'
            ? 'Nothing in Library yet. Upload images or create templates and kits first.'
            : `No ${filter} in Library yet. Create or upload one first.`}
        </div>
      ) : (
        <div className="new-doc-preset-rail" role="listbox" aria-label="Library items">
          {entries.map((entry) => {
            if (entry.kind === 'image') {
              const a = entry.asset;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="new-doc-preset-card"
                  disabled={busy}
                  onClick={() => void openEntry(entry)}
                >
                  <span className="new-doc-preset-preview" aria-hidden="true">
                    <span className="new-doc-lib-img-frame">
                      <AssetMedia assetId={a.id} fit="cover" />
                    </span>
                  </span>
                  <span className="new-doc-preset-meta">
                    <span className="new-doc-preset-name">{a.name || 'Image'}</span>
                    <span className="new-doc-preset-dims num">
                      {a.width && a.height ? `${a.width} × ${a.height}` : 'Image'}
                    </span>
                  </span>
                </button>
              );
            }
            if (entry.kind === 'template') {
              const s = entry.subject;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="option"
                  aria-selected={false}
                  className="new-doc-preset-card"
                  disabled={busy}
                  onClick={() => void openEntry(entry)}
                >
                  <span className="new-doc-preset-preview" aria-hidden="true">
                    <span className="new-doc-tpl-preview-frame">
                      <TemplateThumb item={s} guides={false} />
                    </span>
                  </span>
                  <span className="new-doc-preset-meta">
                    <span className="new-doc-preset-name">{s.name}</span>
                    <span className="new-doc-preset-dims">Template</span>
                  </span>
                </button>
              );
            }
            const s = entry.subject;
            const meta = KIT_META[s.kind as keyof typeof KIT_META];
            const Icon = meta?.icon;
            return (
              <button
                key={entry.id}
                type="button"
                role="option"
                aria-selected={false}
                className="new-doc-preset-card"
                disabled={busy}
                onClick={() => void openEntry(entry)}
              >
                <span className="new-doc-preset-preview" aria-hidden="true">
                  <span className="new-doc-kit-glyph">
                    {Icon ? <Icon size={22} aria-hidden="true" /> : null}
                  </span>
                </span>
                <span className="new-doc-preset-meta">
                  <span className="new-doc-preset-name">{s.name}</span>
                  <span className="new-doc-preset-dims">{meta?.singular ?? s.kind}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
