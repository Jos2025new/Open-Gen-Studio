import { type ReactNode } from 'react';
import { ChevronDown, Frame, Sparkles, SwatchBook, type LucideIcon } from '../ui/icons';
import { useStore } from '../../store/store';
import { usePref } from '../ui/hooks';
import { Popover, usePopover } from '../ui/Popover';
import {
  CREATE,
  OMNI_ITEM,
  SPACES,
  TOOLS_MAIN,
  TOOLS_MORE,
  openBrandLibrary,
  openCreate,
  openDesigns,
  openOmni,
  openSpace,
  openTool,
} from './navModel';
import { SidebarSessions } from './SidebarSessions';

/*
 * Sidebar destinations:
 *   Home (in Sidebar.tsx) + Explore (Create & Tools flyout)
 *   --
 *   Spaces (Studio, Canvas, Designer, Omnicanvas)
 *   --
 *   Designs · Brand Library (quick links into Library categories)
 *   --
 *   Sessions (inline list in wide mode with Search & Sort/Options)
 */

interface Entry { key: string; label: string; hint?: string; icon: LucideIcon; active?: boolean; soon?: boolean; run: () => void }

function useEntries(): { spaces: Entry[]; create: Entry[]; tools: Entry[] } {
  const workspace = useStore((s) => s.ui.workspace);
  const home = useStore((s) => !!s.ui.home);
  const space = useStore((s) => s.ui.space);
  const mode = useStore((s) => s.composer.mode);
  const toolOp = useStore((s) => s.ui.toolOp);
  const omni = useStore((s) => !!s.ui.omni);
  const toTool = (t: (typeof TOOLS_MAIN)[number]): Entry => ({
    key: t.id,
    label: t.label,
    icon: t.icon,
    active: !home && space === 'tools' && toolOp === t.id,
    run: () => openTool(t),
  });
  return {
    spaces: SPACES.map((s): Entry => ({
      key: s.id,
      label: s.label,
      hint: s.hint,
      icon: s.icon,
      active: !home && !space && !omni && s.workspace === workspace,
      run: () => openSpace(s),
    })).concat([{
      key: OMNI_ITEM.id,
      label: OMNI_ITEM.label,
      hint: OMNI_ITEM.hint,
      icon: OMNI_ITEM.icon,
      active: !home && !space && omni,
      run: openOmni,
    }]),
    create: CREATE.map((c) => ({
      key: c.id,
      label: c.label,
      hint: c.soon ? 'Soon' : c.hint,
      icon: c.icon,
      soon: c.soon,
      active: !home && space === 'create' && mode === c.mode,
      run: () => openCreate(c),
    })),
    tools: [...TOOLS_MAIN, ...TOOLS_MORE].map(toTool),
  };
}

function Item({ e, variant, after }: { e: Entry; variant: 'row' | 'tile'; after?: () => void }) {
  return (
    <button
      type="button"
      className={`nav-item is-${variant} ${e.active ? 'is-active' : ''}`}
      disabled={e.soon}
      aria-label={e.soon ? `${e.label} — soon` : e.label}
      aria-current={e.active ? 'page' : undefined}
      data-tip={variant === 'row' ? undefined : e.hint}
      onClick={() => { e.run(); after?.(); }}
    >
      <e.icon size={variant === 'tile' ? 20 : 16} strokeWidth={1.7} />
      <span className="nav-item-label">{e.label}</span>
      {e.soon && variant === 'row' ? <span className="nav-soon">Soon</span> : null}
    </button>
  );
}

function Section({ id, title, defaultClosed = false, children }: { id: string; title: string; defaultClosed?: boolean; children: ReactNode }) {
  const [closed, setClosed] = usePref(`ogs:nav-${id}-closed`, defaultClosed);
  return (
    <section className="nav-section" aria-label={title}>
      <button type="button" className="nav-head" aria-expanded={!closed} onClick={() => setClosed(!closed)}>
        <span>{title}</span>
        <ChevronDown size={12} className={closed ? 'is-closed' : ''} />
      </button>
      {closed ? null : children}
    </section>
  );
}

/** Explore trigger: flyout popover on tablet/desktop; inline collapsible section on mobile so it never overflows 375px. */
function ExploreTrigger({ wide, mobile, create, tools, onNavigate }: { wide: boolean; mobile?: boolean; create: Entry[]; tools: Entry[]; onNavigate?: () => void }) {
  const pop = usePopover();
  const [inlineOpen, setInlineOpen] = usePref('ogs:nav-explore-mobile', false);
  const active = create.some((c) => c.active) || tools.some((t) => t.active);
  const afterPick = () => { pop.close(); onNavigate?.(); };
  if (wide && mobile) {
    return (
      <div className="nav-explore-inline">
        <button
          type="button"
          className={`nav-item is-row ${active ? 'is-active' : ''}`}
          aria-label="Explore"
          aria-expanded={inlineOpen}
          onClick={() => setInlineOpen(!inlineOpen)}
        >
          <Sparkles size={16} strokeWidth={1.7} />
          <span className="nav-item-label">Explore</span>
          <ChevronDown size={12} className={`nav-inline-chev${inlineOpen ? '' : ' is-closed'}`} />
        </button>
        {inlineOpen && (
          <div className="nav-explore-body">
            <div className="nav-explore-sub">Create</div>
            <div className="nav-grid">
              {create.map((e) => <Item key={e.key} e={e} variant="tile" after={onNavigate} />)}
            </div>
            <div className="nav-explore-sub">Tools</div>
            <div className="nav-list">
              {tools.slice(0, 8).map((e) => <Item key={e.key} e={e} variant="row" after={onNavigate} />)}
            </div>
          </div>
        )}
      </div>
    );
  }
  return (
    <>
      {wide ? (
        <button
          ref={pop.ref}
          type="button"
          className={`nav-item is-row ${active ? 'is-active' : ''} ${pop.open ? 'is-open' : ''}`}
          aria-label="Explore"
          aria-haspopup="menu"
          aria-expanded={pop.open}
          onClick={pop.toggle}
        >
          <Sparkles size={16} strokeWidth={1.7} />
          <span className="nav-item-label">Explore</span>
        </button>
      ) : (
        <button
          ref={pop.ref}
          type="button"
          className={`side-btn nav-icon ${active ? 'is-active' : ''} ${pop.open ? 'is-open' : ''}`}
          aria-label="Explore"
          aria-haspopup="menu"
          aria-expanded={pop.open}
          data-tip={pop.open ? undefined : 'Explore · Create & Tools'}
          data-tip-side="right"
          onClick={pop.toggle}
        >
          <Sparkles size={18} strokeWidth={1.7} />
        </button>
      )}
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} placement="right-start" width={368} label="Explore">
        <div className="nav-flyout-title">Create</div>
        <div className="nav-flyout" role="menu" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
          {create.map((e) => <Item key={e.key} e={e} variant="tile" after={afterPick} />)}
        </div>
        <div className="nav-flyout-title">Tools</div>
        <div className="nav-flyout nav-flyout-tools" role="menu" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          {tools.map((e) => <Item key={e.key} e={e} variant="tile" after={afterPick} />)}
        </div>
      </Popover>
    </>
  );
}

function WideNav({ mobile, onNavigate }: { mobile?: boolean; onNavigate?: () => void }) {
  const { spaces, create, tools } = useEntries();
  return (
    <>
      <div className="nav-list nav-primary">
        <ExploreTrigger wide mobile={mobile} create={create} tools={tools} onNavigate={onNavigate} />
      </div>
      <hr className="nav-sep" />
      <div className="nav-list">
        <button type="button" className="nav-item is-row" onClick={() => { openDesigns(); onNavigate?.(); }}>
          <Frame size={16} strokeWidth={1.7} />
          <span className="nav-item-label">Designs</span>
        </button>
        <button type="button" className="nav-item is-row" onClick={() => { openBrandLibrary(); onNavigate?.(); }}>
          <SwatchBook size={16} strokeWidth={1.7} />
          <span className="nav-item-label">Brand Library</span>
        </button>
      </div>
      <hr className="nav-sep" />
      <Section id="spaces" title="Spaces">
        <div className="nav-list">{spaces.map((e) => <Item key={e.key} e={e} variant="row" after={onNavigate} />)}</div>
      </Section>
      <hr className="nav-sep" />
      <SidebarSessions onNavigate={onNavigate} />
    </>
  );
}

/** A destination as its own icon in the narrow bar. */
function Direct({ e, onNavigate }: { e: Entry; onNavigate?: () => void }) {
  return (
    <button
      type="button"
      className={`side-btn nav-icon ${e.active ? 'is-active' : ''}`}
      aria-label={e.label}
      aria-current={e.active ? 'page' : undefined}
      data-tip={e.hint ? `${e.label} — ${e.hint}` : e.label}
      data-tip-side="right"
      onClick={() => { e.run(); onNavigate?.(); }}
    >
      <e.icon size={18} strokeWidth={1.7} />
    </button>
  );
}

function NarrowNav({ onNavigate }: { onNavigate?: () => void }) {
  const { spaces, create, tools } = useEntries();
  return (
    <>
      <ExploreTrigger wide={false} create={create} tools={tools} onNavigate={onNavigate} />
      <span className="side-sep" aria-hidden="true" />
      <button type="button" className="side-btn nav-icon" aria-label="Designs" data-tip="Designs" data-tip-side="right" onClick={() => { openDesigns(); onNavigate?.(); }}>
        <Frame size={18} strokeWidth={1.7} />
      </button>
      <button type="button" className="side-btn nav-icon" aria-label="Brand Library" data-tip="Brand Library" data-tip-side="right" onClick={() => { openBrandLibrary(); onNavigate?.(); }}>
        <SwatchBook size={18} strokeWidth={1.7} />
      </button>
      <span className="side-sep" aria-hidden="true" />
      {spaces.map((e) => <Direct key={e.key} e={e} onNavigate={onNavigate} />)}
    </>
  );
}

export function SidebarNav({ wide, mobile, onNavigate }: { wide: boolean; mobile?: boolean; onNavigate?: () => void }) {
  return wide ? <WideNav mobile={mobile} onNavigate={onNavigate} /> : <NarrowNav onNavigate={onNavigate} />;
}
