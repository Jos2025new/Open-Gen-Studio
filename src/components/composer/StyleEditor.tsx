import { useMemo, useRef, useState } from 'react';
import { Check, Pencil, Plus, Sparkles, Upload, X } from '../ui/icons';
import { uploadFiles } from '../../engine/actions';
import { saveVisualStyle } from '../../engine/activeStyle';
import { FONT_NAMES, fontNames } from '../../engine/design/doc';
import { PICTURE_ACCEPT } from '../../lib/imports';
import {
  normalizeStyleColors,
  normalizeStyleHex,
  rebalanceStyleColors,
  type StyleColor,
  type StyleFont,
  type StyleFontKind,
} from '../../engine/styleSpec';
import type { Subject } from '../../engine/types';
import { setUi, toast, useStore } from '../../store/store';
import { AssetMedia } from '../ui/AssetMedia';
import { Button } from '../ui/primitives';

export function StyleColorBar({ colors, mini = false }: { colors?: readonly StyleColor[]; mini?: boolean }) {
  const valid = normalizeStyleColors(colors);
  if (!valid.length) return null;
  const sum = valid.reduce((acc, c) => acc + (c.pct > 0 ? c.pct : 1), 0) || 1;
  return (
    <span className={mini ? 'style-mini-bar' : 'style-pct-bar'} aria-label="Color combination">
      {valid.map((c, i) => (
        <span
          key={`${c.hex}-${i}`}
          style={{ width: `${((c.pct > 0 ? c.pct : 1) / sum) * 100}%`, background: c.hex }}
          title={`${c.pct}% ${c.hex.toUpperCase()}${c.role ? ` (${c.role})` : ''}`}
        />
      ))}
    </span>
  );
}

export function StyleForm({ initial, onSaved, onCancel }: { initial?: Subject; onSaved: (saved: Subject) => void; onCancel?: () => void }) {
  const assets = useStore((s) => s.assets);
  const library = useStore((s) => s.library);
  const attachments = useStore((s) => s.composer.attachments);
  const attachedImages = useMemo(() => attachments.filter((id) => assets[id]?.kind === 'image'), [attachments, assets]);

  const [name, setName] = useState(initial?.name ?? '');
  const [description, setDescription] = useState(initial?.description ?? '');
  const [mainAssetId, setMainAssetId] = useState<string | null>(() => initial?.frontalAssetId ?? attachedImages[0] ?? null);
  const [refAssetIds, setRefAssetIds] = useState<string[]>(() => initial?.refAssetIds ?? attachedImages.slice(1, 9));
  const [colors, setColors] = useState<StyleColor[]>(() =>
    initial?.styleSpec?.colors?.length
      ? initial.styleSpec.colors.map((c) => ({ ...c }))
      : [
          { hex: '#1e222b', pct: 60, role: 'dominant' },
          { hex: '#e8dcc8', pct: 25, role: 'secondary' },
          { hex: '#ff5a36', pct: 15, role: 'accent' },
        ],
  );
  const [fonts, setFonts] = useState<StyleFont[]>(() => (initial?.styleSpec?.fonts?.length ? initial.styleSpec.fonts.map((f) => ({ ...f })) : []));
  const [showPicker, setShowPicker] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const exactFontOptions = useMemo(() => [...new Set([...FONT_NAMES, ...fontNames(library)])], [library]);
  const recentImages = useMemo(
    () =>
      Object.values(assets)
        .filter((a) => a.kind === 'image')
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, 18),
    [assets],
  );

  const pctTotal = colors.reduce((acc, c) => acc + (Number.isFinite(c.pct) ? c.pct : 0), 0);

  const addImageId = (id: string) => {
    if (!mainAssetId) {
      setMainAssetId(id);
      setRefAssetIds((xs) => xs.filter((x) => x !== id));
    } else if (id !== mainAssetId && !refAssetIds.includes(id)) {
      setRefAssetIds((xs) => [...xs, id].slice(0, 12));
    }
  };

  const removeImageId = (id: string) => {
    if (id === mainAssetId) {
      const [nextMain, ...rest] = refAssetIds;
      setMainAssetId(nextMain ?? null);
      setRefAssetIds(rest);
    } else {
      setRefAssetIds((xs) => xs.filter((x) => x !== id));
    }
  };

  const handleUpload = async (files: FileList | null) => {
    if (!files?.length) return;
    const ids = await uploadFiles([...files]);
    if (!ids.length) return;
    useStore.setState((st) => ({
      assets: { ...st.assets, ...Object.fromEntries(ids.flatMap((id) => (st.assets[id] ? [[id, { ...st.assets[id], kept: true }]] : []))) },
    }));
    ids.forEach(addImageId);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const saved = saveVisualStyle({
        id: initial?.id,
        name,
        description,
        mainAssetId,
        refAssetIds,
        colors,
        fonts,
        activate: initial ? undefined : true,
        replace: Boolean(initial),
      });
      toast(`Style “${saved.name}” saved${initial ? '' : ' and active'}.`, 'success');
      onSaved(saved);
    } catch (err) {
      toast((err as Error).message, 'error');
    }
  };

  const allPicked = [mainAssetId, ...refAssetIds].filter((id): id is string => Boolean(id && assets[id]));

  return (
    <form className="style-form" onSubmit={submit}>
      <div className="style-form-section">
        <label className="style-form-head" htmlFor="ogs-style-name">Style name</label>
        <input
          id="ogs-style-name"
          className="text-input"
          autoFocus
          aria-label="Style name"
          placeholder="e.g. Neo Cel Ink, Editorial Gouache…"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>

      <div className="style-form-section">
        <div className="style-form-head">
          <span>Images (main + style references)</span>
          <span>
            <button type="button" className="link-btn" onClick={() => fileRef.current?.click()}>
              <Upload size={12} /> Upload
            </button>
            {recentImages.length ? (
              <>
                {' · '}
                <button type="button" className="link-btn" onClick={() => setShowPicker((v) => !v)}>
                  {showPicker ? 'Hide recent' : 'Pick from session'}
                </button>
              </>
            ) : null}
          </span>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept={PICTURE_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            void handleUpload(e.target.files);
            e.target.value = '';
          }}
        />
        {allPicked.length ? (
          <div className="style-thumbs-row">
            {allPicked.map((id, i) => (
              <div key={id} className={`style-thumb-slot ${i === 0 && id === mainAssetId ? 'is-main' : ''}`}>
                <button
                  type="button"
                  className="attachment-preview-button"
                  title={i === 0 ? 'Main style image' : 'Click to set as main style image'}
                  onClick={() => {
                    if (id !== mainAssetId) {
                      setRefAssetIds((xs) => [...(mainAssetId ? [mainAssetId] : []), ...xs.filter((x) => x !== id)]);
                      setMainAssetId(id);
                    }
                  }}
                >
                  <AssetMedia assetId={id} hoverPlay={false} draggable={false} />
                </button>
                <span className="style-thumb-badge">{id === mainAssetId ? 'Main' : `Ref ${i}`}</span>
                <button type="button" className="style-thumb-rm" aria-label={`Remove style image ${i + 1}`} onClick={() => removeImageId(id)}>
                  <X size={10} />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <span className="faint">Optional: upload or pick a main image and extra style references.</span>
        )}
        {showPicker && recentImages.length ? (
          <div className="style-asset-picker" role="group" aria-label="Session images">
            {recentImages.map((a) => {
              const picked = a.id === mainAssetId || refAssetIds.includes(a.id);
              return (
                <button
                  key={a.id}
                  type="button"
                  className={`style-asset-pick ${picked ? 'is-picked' : ''}`}
                  aria-label={`Toggle image ${a.name || a.id}`}
                  onClick={() => (picked ? removeImageId(a.id) : addImageId(a.id))}
                >
                  <AssetMedia assetId={a.id} hoverPlay={false} draggable={false} />
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      <div className="style-form-section">
        <div className="style-form-head">
          <span>Colors & combination ({pctTotal}%)</span>
          <span>
            {colors.length > 0 && pctTotal !== 100 ? (
              <button type="button" className="link-btn" onClick={() => setColors((cs) => rebalanceStyleColors(cs))}>
                Normalize 100%
              </button>
            ) : null}
            {colors.length < 10 ? (
              <>
                {colors.length > 0 && pctTotal !== 100 ? ' · ' : ''}
                <button type="button" className="link-btn" onClick={() => setColors((cs) => [...cs, { hex: '#6366f1', pct: 10, role: '' }])}>
                  + Color
                </button>
              </>
            ) : null}
          </span>
        </div>
        <StyleColorBar colors={colors} />
        {colors.map((c, i) => (
          <div key={i} className="style-color-row">
            <input
              type="color"
              className="style-color-input"
              aria-label={`Color picker ${i + 1}`}
              value={normalizeStyleHex(c.hex) ?? '#000000'}
              onChange={(e) => setColors((cs) => cs.map((x, j) => (j === i ? { ...x, hex: e.target.value } : x)))}
            />
            <input
              className="text-input num"
              aria-label={`Color hex ${i + 1}`}
              value={c.hex}
              placeholder="#RRGGBB"
              onChange={(e) => setColors((cs) => cs.map((x, j) => (j === i ? { ...x, hex: e.target.value } : x)))}
            />
            <input
              type="number"
              className="num-input num"
              aria-label={`Color percentage ${i + 1}`}
              min={0}
              max={100}
              value={c.pct}
              onChange={(e) => setColors((cs) => cs.map((x, j) => (j === i ? { ...x, pct: Number(e.target.value) } : x)))}
            />
            <input
              className="text-input"
              aria-label={`Color role ${i + 1}`}
              placeholder="Role (base, accent…)"
              value={c.role ?? ''}
              onChange={(e) => setColors((cs) => cs.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}
            />
            <button type="button" className="link-btn" aria-label={`Remove color ${i + 1}`} onClick={() => setColors((cs) => cs.filter((_, j) => j !== i))}>
              <X size={12} />
            </button>
          </div>
        ))}
      </div>

      <div className="style-form-section">
        <div className="style-form-head">
          <span>Fonts (exact or type)</span>
          {fonts.length < 6 ? (
            <button type="button" className="link-btn" onClick={() => setFonts((fs) => [...fs, { name: '', kind: 'type', role: 'heading' }])}>
              + Font
            </button>
          ) : null}
        </div>
        <datalist id="ogs-exact-fonts">
          {exactFontOptions.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        {fonts.map((f, i) => (
          <div key={i} className="style-font-row">
            <select
              className="select"
              aria-label={`Font mode ${i + 1}`}
              value={f.kind}
              onChange={(e) => setFonts((fs) => fs.map((x, j) => (j === i ? { ...x, kind: e.target.value as StyleFontKind } : x)))}
            >
              <option value="exact">Exact</option>
              <option value="type">Type</option>
            </select>
            <input
              className="text-input"
              aria-label={`Font name ${i + 1}`}
              list={f.kind === 'exact' ? 'ogs-exact-fonts' : undefined}
              placeholder={f.kind === 'exact' ? 'Exact font (e.g. Outfit)' : 'Font style (e.g. Bold geometric sans)'}
              value={f.name}
              onChange={(e) => setFonts((fs) => fs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
            />
            <input
              className="text-input"
              aria-label={`Font role ${i + 1}`}
              placeholder="Role (title…)"
              value={f.role ?? ''}
              onChange={(e) => setFonts((fs) => fs.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))}
            />
            <button type="button" className="link-btn" aria-label={`Remove font ${i + 1}`} onClick={() => setFonts((fs) => fs.filter((_, j) => j !== i))}>
              <X size={12} />
            </button>
          </div>
        ))}
      </div>

      <div className="style-form-section">
        <label className="style-form-head" htmlFor="ogs-style-desc">Description</label>
        <textarea
          id="ogs-style-desc"
          className="text-input"
          rows={3}
          aria-label="Style description"
          placeholder="Line weight, shading, lighting, textures, medium and mood…"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>

      <div className="style-form-actions">
        {onCancel ? (
          <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button size="sm" variant="primary" icon={Plus} type="submit" disabled={!name.trim()}>
          {initial ? 'Save changes' : 'Save style'}
        </Button>
      </div>
    </form>
  );
}

export function StyleDetailView({
  item,
  active,
  onToggleUse,
  onEdit,
}: {
  item: Subject;
  active: boolean;
  onToggleUse: () => void;
  onEdit: () => void;
}) {
  const assets = useStore((s) => s.assets);
  const images = [item.frontalAssetId, ...item.refAssetIds].filter((id): id is string => Boolean(id && assets[id]));
  const colors = normalizeStyleColors(item.styleSpec?.colors);
  const fonts = item.styleSpec?.fonts ?? [];

  const copyColor = (hex: string) => {
    void navigator.clipboard?.writeText(hex.toUpperCase()).catch(() => undefined);
    toast(`Copied ${hex.toUpperCase()}`, 'info');
  };

  return (
    <div className="style-form">
      {images.length ? (
        <div className="style-thumbs-row">
          {images.map((id, i) => (
            <div key={id} className={`style-thumb-slot ${i === 0 && id === item.frontalAssetId ? 'is-main' : ''}`}>
              <button
                type="button"
                className="attachment-preview-button"
                aria-label={`View style image ${i + 1}`}
                onClick={() => setUi({ lightbox: { assetIds: images, index: i } })}
              >
                <AssetMedia assetId={id} hoverPlay={false} draggable={false} />
              </button>
              <span className="style-thumb-badge">{i === 0 && id === item.frontalAssetId ? 'Main' : `Ref ${i}`}</span>
            </div>
          ))}
        </div>
      ) : null}

      {colors.length ? (
        <div className="style-form-section">
          <span className="style-form-head">Color combination</span>
          <StyleColorBar colors={colors} />
          <div className="style-thumbs-row">
            {colors.map((c, i) => (
              <button
                key={`${c.hex}-${i}`}
                type="button"
                className="style-strip-swatch"
                title="Click to copy hex"
                onClick={() => copyColor(c.hex)}
              >
                <span className="style-strip-dot" style={{ background: c.hex }} />
                <span>{c.pct}%</span>
                <span className="num">{c.hex.toUpperCase()}</span>
                {c.role ? <span className="faint">· {c.role}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {fonts.length ? (
        <div className="style-form-section">
          <span className="style-form-head">Fonts</span>
          <div className="style-thumbs-row">
            {fonts.map((f, i) => (
              <span key={`${f.name}-${i}`} className="style-strip-font">
                {f.kind === 'exact' ? `"${f.name}"` : `Type: ${f.name}`}
                {f.role ? ` · ${f.role}` : ''}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {item.description ? (
        <div className="style-form-section">
          <span className="style-form-head">Description</span>
          <p className="faint" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
            {item.description}
          </p>
        </div>
      ) : null}

      <div className="style-form-actions">
        <Button size="sm" variant="secondary" icon={Pencil} type="button" onClick={onEdit}>
          Edit
        </Button>
        <Button size="sm" variant={active ? 'secondary' : 'primary'} icon={active ? Check : Sparkles} type="button" onClick={onToggleUse}>
          {active ? 'In use (turn off)' : 'Use style'}
        </Button>
      </div>
    </div>
  );
}
