import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { MenuItem } from '../ui/primitives';
import { Popover, usePopover } from '../ui/Popover';
import { type LucideIcon } from '../ui/icons';
import { variantKey, withKey, type ToolboxFamily, type ToolboxVariant } from './toolboxModel';

export type ToolsCategoryId = 'draw' | 'vector' | 'select' | 'rulers' | 'view';

export const TOOLS_CATEGORIES: ReadonlyArray<{ id: ToolsCategoryId; label: string; families: readonly string[] }> = [
  { id: 'draw', label: 'Draw', families: ['brush', 'eraser'] },
  { id: 'vector', label: 'Vector', families: ['pen', 'shapes', 'shape-builder', 'knife'] },
  { id: 'select', label: 'Select', families: ['select'] },
  { id: 'rulers', label: 'Rulers', families: ['ruler'] },
  { id: 'view', label: 'View', families: ['pan'] },
];

type ToolCell = { family: ToolboxFamily; variant: ToolboxVariant };
type CategoryGroup = { id: ToolsCategoryId; label: string; cells: ToolCell[] };

function groupFamilies(families: ToolboxFamily[]): CategoryGroup[] {
  const claimed = new Set<string>();
  const groups: CategoryGroup[] = [];
  for (const cat of TOOLS_CATEGORIES) {
    const cells: ToolCell[] = [];
    for (const fid of cat.families) {
      const fam = families.find((f) => f.id === fid);
      if (!fam) continue;
      claimed.add(fam.id);
      for (const variant of fam.variants) {
        if (!variant.soon) cells.push({ family: fam, variant });
      }
    }
    if (cells.length > 0) groups.push({ id: cat.id, label: cat.label, cells });
  }
  const extra = families.filter((f) => !claimed.has(f.id)).flatMap((family) =>
    family.variants.filter((v) => !v.soon).map((variant) => ({ family, variant })),
  );
  if (extra.length > 0) {
    if (groups.length > 0) groups[0].cells.push(...extra);
    else groups.push({ id: 'draw', label: 'Draw', cells: extra });
  }
  return groups;
}

export type ToolsGridPopoverProps = {
  icon: string;
  label: string;
  active: boolean;
  families: ToolboxFamily[];
  isActive: (family: ToolboxFamily, variant: ToolboxVariant) => boolean;
  blockedReason: (variant: ToolboxVariant) => string | null | undefined;
  onPick: (family: ToolboxFamily, variant: ToolboxVariant) => void;
  vertical: boolean;
  side?: 'left' | 'right';
  iconFor: (name: string) => LucideIcon;
  announce: () => void;
};

/** The Tools button (Designer): categorized compact grid popover (Draw, Vector, Select, Rulers, View) that opens on the active tool's category. */
export function ToolsGridButton({
  icon, label, active, families, isActive, blockedReason, onPick, vertical, side = 'left', iconFor, announce,
}: ToolsGridPopoverProps) {
  const pop = usePopover();
  const closeRef = useRef(pop.close);
  closeRef.current = pop.close;
  useEffect(() => {
    const on = (e: Event) => { if ((e as CustomEvent<string>).detail !== 'tools') closeRef.current(); };
    window.addEventListener('ogs:side-popup', on);
    return () => window.removeEventListener('ogs:side-popup', on);
  }, []);
  const groups = useMemo(() => groupFamilies(families), [families]);
  const activeCatId = useMemo<ToolsCategoryId>(() => {
    for (const g of groups) {
      if (g.cells.some(({ family, variant }) => isActive(family, variant))) return g.id;
    }
    return groups[0]?.id ?? 'draw';
  }, [groups, isActive]);

  const [tab, setTab] = useState<ToolsCategoryId>(activeCatId);
  const prevOpen = useRef(false);
  useEffect(() => {
    if (pop.open && !prevOpen.current) setTab(activeCatId);
    prevOpen.current = pop.open;
  }, [pop.open, activeCatId]);

  const currentTab = groups.some((g) => g.id === tab) ? tab : (groups[0]?.id ?? 'draw');
  const tabRefs = useRef(new Map<ToolsCategoryId, HTMLButtonElement>());

  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir || groups.length < 2) return;
    e.preventDefault();
    e.stopPropagation();
    const idx = groups.findIndex((g) => g.id === currentTab);
    const next = groups[(idx + dir + groups.length) % groups.length];
    if (!next) return;
    setTab(next.id);
    tabRefs.current.get(next.id)?.focus();
  };

  const TriggerIcon = iconFor(icon);
  return <>
    <button
      ref={pop.ref}
      type="button"
      className={`icon-btn icon-btn-md tone-default ${active ? 'is-active' : ''}`}
      aria-label={`Tools · ${label}`}
      aria-pressed={active}
      data-tip={`Tools · ${label}`}
      onClick={() => { if (!pop.open) announce(); pop.toggle(); }}
    >
      <TriggerIcon size={16} strokeWidth={1.75} />
    </button>
    <Popover
      open={pop.open}
      anchor={pop.ref}
      onClose={pop.close}
      placement={vertical ? (side === 'right' ? 'left-start' : 'right-start') : 'top-center'}
      width="content"
      label="Tools"
      className={`tools-grid-pop${vertical ? '' : ' is-tabs-bottom'}`}
    >
      {groups.length > 1 && (
        <div className="tools-grid-tabs" role="tablist" aria-label="Tool categories" onKeyDown={onTabKey}>
          {groups.map((g) => {
            const selected = g.id === currentTab;
            return (
              <button
                key={g.id}
                ref={(el) => { if (el) tabRefs.current.set(g.id, el); else tabRefs.current.delete(g.id); }}
                type="button"
                role="tab"
                id={`tools-tab-${g.id}`}
                aria-selected={selected}
                aria-controls={`tools-panel-${g.id}`}
                tabIndex={selected ? 0 : -1}
                className={`tools-grid-tab${selected ? ' is-active' : ''}`}
                onClick={() => setTab(g.id)}
              >
                {g.label}
              </button>
            );
          })}
        </div>
      )}
      {groups.map((g) => (
        <div
          key={g.id}
          id={`tools-panel-${g.id}`}
          role="tabpanel"
          aria-labelledby={`tools-tab-${g.id}`}
          hidden={g.id !== currentTab}
          className="menu tool-grid"
        >
          {g.cells.map(({ family, variant }) => (
            <MenuItem
              key={`${family.id}-${variant.id}`}
              icon={iconFor(variant.icon)}
              label={variant.label}
              active={isActive(family, variant)}
              disabled={family.variants.length > 1 && !!blockedReason(variant)}
              tip={withKey(variant.label, variantKey(variant))}
              onClick={() => { pop.close(); onPick(family, variant); }}
            />
          ))}
        </div>
      ))}
    </Popover>
  </>;
}
