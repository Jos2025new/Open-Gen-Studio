import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, GripVertical, Plus } from '../ui/icons';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { Segmented } from '../ui/primitives';
import { setUi, useStore } from '../../store/store';
import type { ToolboxFamily, ToolboxVariant } from './toolboxModel';
import { setDesignerToolbarPlace, useDesignerToolbarPlace, type ToolbarPlace } from './ToolPalette';
import { InlineToggle } from './InlineControls';
import {
  moveToolboxSlot,
  reorderToolboxSlot,
  resetToolboxPrefs,
  setToolboxScale,
  setToolboxShowEye,
  togglePinnedTool,
  useToolboxPrefs,
  type CoreSlotId,
  type ToolboxScale,
} from '../../lib/toolboxPrefs';

const SLOT_LABELS: Record<CoreSlotId, string> = {
  edit: 'Edit',
  elements: 'Elements',
  tools: 'Tools',
  settings: 'Settings',
  text: 'Text',
};

function DotsVertical() {
  return (
    <svg viewBox="0 0 24 24" width={16} height={16} fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5.5" r="1.6" />
      <circle cx="12" cy="12" r="1.6" />
      <circle cx="12" cy="18.5" r="1.6" />
    </svg>
  );
}

/** Renders user-pinned extra tools directly inside the Designer toolbox bar. */
export function PinnedToolsList({
  families,
  isActive,
  blockedReason,
  renderIcon,
  onPick,
}: {
  families: ToolboxFamily[];
  isActive: (family: ToolboxFamily, variant: ToolboxVariant) => boolean;
  blockedReason: (variant: ToolboxVariant) => string | null | undefined;
  renderIcon: (name: string) => ReactNode;
  onPick: (family: ToolboxFamily, variant: ToolboxVariant) => void;
}) {
  const { pinned } = useToolboxPrefs();
  if (!pinned.length) return null;
  const lookup = new Map<string, { family: ToolboxFamily; variant: ToolboxVariant }>();
  for (const family of families) {
    for (const variant of family.variants) {
      if (!variant.soon) lookup.set(variant.id, { family, variant });
    }
  }
  return (
    <>
      {pinned.map((id) => {
        const entry = lookup.get(id);
        if (!entry) return null;
        const { family, variant } = entry;
        const active = isActive(family, variant);
        const disabled = Boolean(blockedReason(variant));
        return (
          <span key={`pin-${variant.id}`}>
            <button
              type="button"
              className={`icon-btn icon-btn-md tone-default${active ? ' is-active' : ''}`}
              aria-label={variant.label}
              aria-pressed={active}
              aria-disabled={disabled || undefined}
              data-tip={variant.label}
              onClick={() => { if (!disabled) onPick(family, variant); }}
            >
              {renderIcon(variant.icon)}
            </button>
          </span>
        );
      })}
    </>
  );
}

/** "+" (Pin extra tools) and "⋮" (Toolbox settings: orientation, size, hide eye, reorder icons). */
export function ToolboxCustomize({
  families,
  vertical,
  side,
  renderIcon,
}: {
  families: ToolboxFamily[];
  vertical: boolean;
  side: 'left' | 'right';
  renderIcon: (name: string) => ReactNode;
}) {
  const prefs = useToolboxPrefs();
  const place = useDesignerToolbarPlace();
  const promptHidden = useStore((s) => Boolean(s.ui.promptHidden));
  const pinPop = usePopover();
  const cfgPop = usePopover();
  const [editOrder, setEditOrder] = useState(false);
  const [dragSlot, setDragSlot] = useState<CoreSlotId | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!cfgPop.open) { setEditOrder(false); setDragSlot(null); }
  }, [cfgPop.open]);

  useEffect(() => {
    document.documentElement.dataset.toolboxScale = prefs.scale;
  }, [prefs.scale]);

  const onDragMove = (e: PointerEvent<HTMLDivElement>, slot: CoreSlotId) => {
    if (dragSlot !== slot || !listRef.current) return;
    const rows = [...listRef.current.querySelectorAll<HTMLElement>('.toolbox-order-row')];
    const fromIdx = prefs.order.indexOf(slot);
    if (fromIdx < 0) return;
    let targetIdx = fromIdx;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (e.clientY >= r.top && e.clientY <= r.bottom) { targetIdx = i; break; }
      if (i === 0 && e.clientY < r.top) { targetIdx = 0; break; }
      if (i === rows.length - 1 && e.clientY > r.bottom) { targetIdx = rows.length - 1; break; }
    }
    if (targetIdx !== fromIdx) reorderToolboxSlot(fromIdx, targetIdx);
  };

  const placement = vertical ? (side === 'right' ? 'left-start' : 'right-start') : 'top-start';
  const pinnable = families.flatMap((family) =>
    family.variants.filter((v) => !v.soon && v.tool).map((variant) => ({ family, variant })),
  );

  const toggleShowEye = (next: boolean) => {
    setToolboxShowEye(next);
    if (!next && promptHidden) setUi({ promptHidden: false });
  };

  return (
    <>
      <span>
        <button
          ref={pinPop.ref}
          type="button"
          className={`icon-btn icon-btn-md tone-default toolbox-util-btn${pinPop.open ? ' is-active' : ''}`}
          aria-label="Add tool to toolbox"
          aria-haspopup="dialog"
          aria-expanded={pinPop.open}
          data-tip="Pin tools to toolbox"
          onClick={pinPop.toggle}
        >
          <Plus size={15} />
        </button>
        <Popover open={pinPop.open} anchor={pinPop.ref} onClose={pinPop.close} placement={placement} align="end" width={248} mobileSheet={false} label="Pin tools">
          <PopoverHeader title="Pin tools" />
          <div className="toolbox-pin-grid">
            {pinnable.map(({ variant }) => {
              const on = prefs.pinned.includes(variant.id);
              return (
                <button
                  key={variant.id}
                  type="button"
                  className={`toolbox-pin-item${on ? ' is-on' : ''}`}
                  aria-pressed={on}
                  onClick={() => togglePinnedTool(variant.id)}
                >
                  {renderIcon(variant.icon)}
                  <span className="truncate">{variant.label}</span>
                  {on ? <Check size={12} className="toolbox-pin-check" aria-hidden="true" /> : null}
                </button>
              );
            })}
          </div>
        </Popover>
      </span>
      <span>
        <button
          ref={cfgPop.ref}
          type="button"
          className={`icon-btn icon-btn-md tone-default toolbox-util-btn${cfgPop.open ? ' is-active' : ''}`}
          aria-label="Toolbox settings"
          aria-haspopup="dialog"
          aria-expanded={cfgPop.open}
          data-tip="Toolbox settings"
          onClick={cfgPop.toggle}
        >
          <DotsVertical />
        </button>
        <Popover open={cfgPop.open} anchor={cfgPop.ref} onClose={cfgPop.close} placement={placement} align="end" width={248} mobileSheet={false} label="Toolbox settings">
          <PopoverHeader
            title="Toolbox"
            right={
              <button
                type="button"
                className="viewport-pop-reset"
                onClick={() => {
                  resetToolboxPrefs();
                  setDesignerToolbarPlace('bottom');
                }}
              >
                Reset
              </button>
            }
          />
          <div className="toolbox-cfg-body">
            <div className="toolbox-cfg-row">
              <span className="toolbox-cfg-label">Layout</span>
              <Segmented<ToolbarPlace>
                size="sm"
                value={place}
                options={[
                  { value: 'bottom', label: 'Bar' },
                  { value: 'left', label: 'Left' },
                  { value: 'right', label: 'Right' },
                ]}
                onChange={setDesignerToolbarPlace}
              />
            </div>
            <div className="toolbox-cfg-row">
              <span className="toolbox-cfg-label">Size</span>
              <Segmented<ToolboxScale>
                size="sm"
                value={prefs.scale}
                options={[
                  { value: 'sm', label: 'S' },
                  { value: 'md', label: 'M' },
                  { value: 'lg', label: 'L' },
                ]}
                onChange={setToolboxScale}
              />
            </div>
            <InlineToggle label="Hide-bar eye" checked={prefs.showEye} onChange={toggleShowEye} />
            <div className="toolbox-order-section">
              <button
                type="button"
                className="toolbox-order-toggle"
                aria-expanded={editOrder}
                onClick={() => setEditOrder((v) => !v)}
              >
                <span>Edit order</span>
                {editOrder ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
              </button>
              {editOrder && (
                <div ref={listRef} className="toolbox-order-list" role="list" aria-label="Toolbox icon order">
                  {prefs.order.map((slot) => (
                    <div
                      key={slot}
                      role="listitem"
                      tabIndex={0}
                      className={`toolbox-order-row${dragSlot === slot ? ' is-dragging' : ''}`}
                      aria-label={`${SLOT_LABELS[slot]} — drag or use up/down arrows to reorder`}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.currentTarget.setPointerCapture(e.pointerId);
                        setDragSlot(slot);
                      }}
                      onPointerMove={(e) => onDragMove(e, slot)}
                      onPointerUp={() => setDragSlot(null)}
                      onPointerCancel={() => setDragSlot(null)}
                      onLostPointerCapture={() => setDragSlot(null)}
                      onKeyDown={(e) => {
                        if (e.key === 'ArrowUp') { e.preventDefault(); moveToolboxSlot(slot, -1); }
                        else if (e.key === 'ArrowDown') { e.preventDefault(); moveToolboxSlot(slot, 1); }
                      }}
                    >
                      <GripVertical size={13} className="toolbox-order-grip" aria-hidden="true" />
                      <span>{SLOT_LABELS[slot]}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Popover>
      </span>
    </>
  );
}
