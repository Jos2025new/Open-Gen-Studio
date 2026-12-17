import { useState } from 'react';
import { ArrowLeft, Check, FolderOpen, Palette, Pencil, Plus, X } from '../ui/icons';
import { activeStyle, savedVisualStyles, selectVisualStyle } from '../../engine/activeStyle';
import { normalizeStyleColors } from '../../engine/styleSpec';
import type { Subject } from '../../engine/types';
import { setUi, toast, useStore } from '../../store/store';
import { AssetMedia } from '../ui/AssetMedia';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Button, Chip } from '../ui/primitives';
import { StyleColorBar, StyleDetailView, StyleForm } from './StyleEditor';
import './StyleChip.css';

type PopView = 'list' | 'detail' | 'create' | 'edit';

export function StyleTabButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const current = useStore(activeStyle);
  return (
    <Chip
      icon={Palette}
      active={open || Boolean(current)}
      aria-pressed={open}
      aria-label="Style tab"
      onClick={onToggle}
      data-tip={current ? `Active style: ${current.name} (click to view Style bar)` : 'Open Style tab'}
    >
      <span className="style-tab-chip">
        <span>{current ? `Style · ${current.name}` : 'Style'}</span>
        {current?.styleSpec?.colors?.length ? <StyleColorBar colors={current.styleSpec.colors} mini /> : null}
      </span>
    </Chip>
  );
}

export function StyleStripContent() {
  const current = useStore(activeStyle);
  const library = useStore((s) => s.library);
  const assets = useStore((s) => s.assets);
  const pop = usePopover();
  const saved = savedVisualStyles({ ...useStore.getState(), library }).filter((s) => !s.userHidden || s.id === current?.id);
  const [view, setView] = useState<PopView>('list');
  const [editingTarget, setEditingTarget] = useState<Subject | undefined>(undefined);

  const openPlus = () => {
    const next: PopView = saved.length ? 'list' : 'create';
    setEditingTarget(undefined);
    if (pop.open && view !== next) {
      setView(next);
      return;
    }
    setView(next);
    pop.toggle();
  };

  const openDetail = () => {
    const next: PopView = current ? 'detail' : saved.length ? 'list' : 'create';
    setEditingTarget(current);
    if (pop.open && view !== next) {
      setView(next);
      return;
    }
    setView(next);
    pop.toggle();
  };

  const openEdit = (target: Subject) => {
    setEditingTarget(target);
    setView('edit');
    if (!pop.open) pop.toggle();
  };

  const images = current ? [current.frontalAssetId, ...current.refAssetIds].filter((id): id is string => Boolean(id && assets[id])) : [];
  const colors = normalizeStyleColors(current?.styleSpec?.colors);
  const fonts = current?.styleSpec?.fonts ?? [];

  const popoverTitle =
    view === 'create'
      ? 'New style'
      : view === 'edit'
        ? `Edit ${editingTarget?.name ?? 'style'}`
        : view === 'detail' && current
          ? current.name
          : 'Saved styles';

  const popoverSub =
    view === 'create'
      ? 'Colors, % combination, fonts, description & references.'
      : view === 'list'
        ? 'Pick a style for the agent and prompt, independent of Brand.'
        : undefined;

  return (
    <div className="style-strip-pane" role="region" aria-label="Active style controls">
      {!current ? (
        <button
          ref={pop.ref}
          type="button"
          className="style-plus-btn"
          aria-label="Add style"
          aria-haspopup="dialog"
          aria-expanded={pop.open}
          data-tip={saved.length ? 'Choose a saved style or create one' : 'Create your first visual style'}
          onClick={openPlus}
        >
          <Plus size={14} />
        </button>
      ) : (
        <>
          {images.length ? (
            <button
              type="button"
              className="style-strip-thumb"
              aria-label={`Preview ${current.name} reference images`}
              data-tip={`${images.length} style image${images.length > 1 ? 's' : ''} (click to view)`}
              onClick={() => setUi({ lightbox: { assetIds: images, index: 0 } })}
            >
              <AssetMedia assetId={images[0]} hoverPlay={false} draggable={false} />
            </button>
          ) : null}
          <Chip ref={pop.ref} active={pop.open || true} onClick={openDetail} data-tip="Inspect or switch active style">
            {current.name}
          </Chip>
          {colors.length ? (
            <div className="style-strip-swatches" aria-label="Style colors">
              {colors.slice(0, 5).map((c, i) => (
                <button
                  key={`${c.hex}-${i}`}
                  type="button"
                  className="style-strip-swatch"
                  data-tip={`${c.pct}% ${c.hex.toUpperCase()}${c.role ? ` · ${c.role}` : ''} (click to copy)`}
                  onClick={() => {
                    void navigator.clipboard?.writeText(c.hex.toUpperCase()).catch(() => undefined);
                    toast(`Copied ${c.hex.toUpperCase()}`, 'info');
                  }}
                >
                  <span className="style-strip-dot" style={{ background: c.hex }} />
                  <span>{c.pct}%</span>
                </button>
              ))}
            </div>
          ) : null}
          {fonts.slice(0, 2).map((f, i) => (
            <span key={`${f.name}-${i}`} className="style-strip-font" data-tip={f.role ? `${f.kind}: ${f.name} (${f.role})` : `${f.kind}: ${f.name}`}>
              {f.kind === 'exact' ? f.name : `Aa ${f.name}`}
            </span>
          ))}
          {current.description ? (
            <span className="style-strip-desc" data-tip={current.description}>
              {current.description}
            </span>
          ) : null}
          <button
            type="button"
            className="style-plus-btn"
            aria-label="Edit active style"
            data-tip="Edit style"
            onClick={() => openEdit(current)}
          >
            <Pencil size={12} />
          </button>
          <button
            type="button"
            className="style-plus-btn"
            aria-label="Switch or add style"
            data-tip="Saved styles / New style"
            onClick={() => {
              setView('list');
              if (!pop.open) pop.toggle();
            }}
          >
            <Plus size={13} />
          </button>
          <button
            type="button"
            className="style-plus-btn"
            aria-label="Clear active style"
            data-tip="Stop using this style"
            onClick={() => {
              pop.close();
              selectVisualStyle(null);
            }}
          >
            <X size={13} />
          </button>
        </>
      )}

      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={380} label="Visual style" className="pop-scroll">
        <PopoverHeader title={popoverTitle} sub={popoverSub} />
        <div className="style-pop-body">
          {view === 'detail' && current ? (
            <>
              <div className="style-form-head">
                <button type="button" className="link-btn" onClick={() => setView('list')}>
                  <ArrowLeft size={12} /> All styles ({saved.length})
                </button>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    pop.close();
                    setUi({ panel: 'gallery', libraryCategory: 'style' });
                  }}
                >
                  <FolderOpen size={12} /> Open in Library
                </button>
              </div>
              <StyleDetailView
                item={current}
                active
                onToggleUse={() => {
                  selectVisualStyle(null);
                  pop.close();
                }}
                onEdit={() => openEdit(current)}
              />
            </>
          ) : view === 'create' || view === 'edit' ? (
            <>
              {saved.length > 0 ? (
                <div className="style-form-head">
                  <button type="button" className="link-btn" onClick={() => setView(current && view === 'edit' ? 'detail' : 'list')}>
                    <ArrowLeft size={12} /> Back
                  </button>
                </div>
              ) : null}
              <StyleForm
                initial={view === 'edit' ? editingTarget : undefined}
                onCancel={saved.length > 0 ? () => setView('list') : pop.close}
                onSaved={() => pop.close()}
              />
            </>
          ) : (
            <>
              {saved.map((s) => {
                const cover = s.frontalAssetId ?? s.refAssetIds[0];
                const isOn = s.id === current?.id;
                return (
                  <div key={s.id} className={`style-saved-row ${isOn ? 'is-active' : ''}`}>
                    {cover && assets[cover] ? (
                      <span className="style-strip-thumb">
                        <AssetMedia assetId={cover} hoverPlay={false} draggable={false} />
                      </span>
                    ) : null}
                    <button
                      type="button"
                      className="style-saved-main"
                      onClick={() => {
                        selectVisualStyle(isOn ? null : s.id);
                        pop.close();
                      }}
                    >
                      <span className="pick-name">{s.name}</span>
                      {s.styleSpec?.colors?.length ? <StyleColorBar colors={s.styleSpec.colors} mini /> : null}
                      {s.description ? <span className="pick-desc">{s.description}</span> : null}
                    </button>
                    {isOn ? <Check size={14} className="pick-check" /> : null}
                    <button type="button" className="link-btn" aria-label={`Edit ${s.name}`} onClick={() => openEdit(s)}>
                      <Pencil size={13} />
                    </button>
                  </div>
                );
              })}
              <div className="style-form-actions" style={{ justifyContent: 'space-between' }}>
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    pop.close();
                    setUi({ panel: 'gallery', libraryCategory: 'style' });
                  }}
                >
                  <FolderOpen size={12} /> Library → Style
                </button>
                <Button
                  size="sm"
                  variant="primary"
                  icon={Plus}
                  type="button"
                  onClick={() => {
                    setEditingTarget(undefined);
                    setView('create');
                  }}
                >
                  New style
                </Button>
              </div>
            </>
          )}
        </div>
      </Popover>
    </div>
  );
}
