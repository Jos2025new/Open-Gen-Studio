import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Bot, Check, ChevronDown, ChevronRight, FolderOpen, LayoutGrid, MessageSquare, Network, Paperclip, PenTool, Plus, Sparkles, Workflow } from '../ui/icons';
import { MODES } from './ModeMenu';
import { AssetMedia } from '../ui/AssetMedia';
import { openLibrary, openOmni } from '../shell/navModel';
import type { SessionSpaceId } from '../shell/SpaceTabsButton';
import { isListed } from '../../lib/assetFilter';
import { Popover, usePopover, type Placement } from '../ui/Popover';
import { setComposer, setUi, useStore } from '../../store/store';

const SPACES: Array<{ id: SessionSpaceId; label: string; icon: typeof MessageSquare }> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'node', label: 'Nodes', icon: Workflow },
  { id: 'designer', label: 'Designer', icon: PenTool },
  { id: 'omni', label: 'Omnicanvas', icon: Network },
];

function Row({ icon, label, right, active, disabled, tip, onClick }: { icon?: ReactNode; label: ReactNode; right?: ReactNode; active?: boolean; disabled?: boolean; tip?: string; onClick: () => void }) {
  return <button type="button" className={`composer-options-file ${active ? 'is-active' : ''}`} disabled={disabled} data-tip={tip} onClick={onClick}>
    {icon}<span className="truncate">{label}</span>{right}
  </button>;
}

/** The "+": a single-column vertical control center with inline accordion groups. */
export function ComposerOptions({ label, disabled, onAdd, onAsset, placement }: { label: string; disabled: boolean; onAdd: () => void; onAsset: (id: string) => void; placement?: Placement }) {
  const pop = usePopover();
  const [expanded, setExpanded] = useState<'library' | 'create' | 'spaces' | null>(null);
  const mode = useStore((s) => s.composer.mode);
  const workspace = useStore((s) => s.ui.workspace);
  const omni = useStore((s) => Boolean(s.ui.omni));
  const openSpacesRaw = useStore((s) => s.sessions[s.activeSessionId]?.openSpaces);
  const dockPref = useStore((s) => s.ui.designerDock) ?? 'tools';
  const assets = useStore((s) => s.assets);

  const activeSpace: SessionSpaceId = omni ? 'omni' : workspace;
  const activeSpaces = useMemo(() => {
    const list = Array.isArray(openSpacesRaw) && openSpacesRaw.length ? openSpacesRaw : [activeSpace];
    const ids = list.includes(activeSpace) ? list : [...list, activeSpace];
    return SPACES.filter((s) => ids.includes(s.id));
  }, [openSpacesRaw, activeSpace]);

  useEffect(() => {
    if (!pop.open) {
      setExpanded(null);
      return;
    }
    const frame = requestAnimationFrame(() => {
      document.querySelector<HTMLButtonElement>('.control-center button:not(:disabled)')?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [pop.open]);

  const openDesignerCorner = (view: 'chat' | 'create') => {
    if (workspace === 'designer') window.dispatchEvent(new CustomEvent('ogs:designer-corner', { detail: view }));
  };
  const pick = (fn: () => void) => () => { pop.close(); fn(); };
  const canvasName = workspace === 'designer' ? 'the design' : workspace === 'node' ? 'the node canvas' : '';
  const toolsShown = workspace === 'designer' && dockPref === 'tools';
  const recentAssets = Object.values(assets).filter(isListed).sort((a, b) => b.createdAt - a.createdAt).slice(0, 6);

  return (
    <>
      <button ref={pop.ref} type="button" className={`composer-options-trigger ${pop.open ? 'is-open' : ''}`} aria-label="Control center" aria-haspopup="dialog" aria-expanded={pop.open} onClick={pop.toggle}>
        <Plus size={19} />
      </button>
      <Popover open={pop.open} anchor={pop.ref} onClose={pop.close} width={260} align="start" placement={placement} clearOf={placement ? undefined : '.composer'} label="Control center" className="composer-options control-center">
        <div className={`control-center-list ${expanded ? 'has-open' : ''}`}>
          <Row icon={<Paperclip size={16} />} label={label} disabled={disabled} onClick={pick(onAdd)} />
          {canvasName ? <Row icon={<Plus size={16} />} label={<>Upload image to {canvasName}</>} onClick={pick(() => window.dispatchEvent(new Event('ogs:upload')))} /> : null}

          <div className={`control-center-group ${expanded === 'library' ? 'is-open' : ''}`}>
            <button
              type="button"
              className="composer-options-file control-center-group-head"
              aria-expanded={expanded === 'library'}
              onClick={() => setExpanded((v) => (v === 'library' ? null : 'library'))}
            >
              <FolderOpen size={16} />
              <span className="truncate">Library</span>
              {expanded === 'library' ? <ChevronDown size={14} className="menu-right" /> : <ChevronRight size={14} className="menu-right" />}
            </button>
            {expanded === 'library' ? (
              <div className="control-center-group-body">
                {recentAssets.length ? (
                  <div className="control-center-thumbs">
                    {recentAssets.map((a) => (
                      <button key={a.id} type="button" aria-label={`Attach ${a.kind}`} data-tip="Attach to the prompt" onClick={pick(() => onAsset(a.id))}>
                        <AssetMedia assetId={a.id} hoverPlay={false} autoPlay={false} draggable={false} />
                      </button>
                    ))}
                  </div>
                ) : null}
                <Row icon={<FolderOpen size={16} />} label="Open Library" onClick={pick(openLibrary)} />
              </div>
            ) : null}
          </div>

          <div className={`control-center-group ${expanded === 'create' ? 'is-open' : ''}`}>
            <button
              type="button"
              className="composer-options-file control-center-group-head"
              aria-expanded={expanded === 'create'}
              onClick={() => setExpanded((v) => (v === 'create' ? null : 'create'))}
            >
              <Sparkles size={16} />
              <span className="truncate">Create</span>
              {expanded === 'create' ? <ChevronDown size={14} className="menu-right" /> : <ChevronRight size={14} className="menu-right" />}
            </button>
            {expanded === 'create' ? (
              <div className="control-center-group-body">
                {MODES.filter((m) => m.id !== 'agent').map((m) => {
                  const off = workspace === 'designer' && (m.id === 'video' || m.id === 'audio' || m.id === 'model3d');
                  return (
                    <Row
                      key={m.id}
                      icon={<m.icon size={16} />}
                      label={m.label}
                      active={m.id === mode}
                      disabled={off}
                      tip={off ? 'Designer layers hold images, text and shapes' : undefined}
                      right={m.id === mode ? <Check size={14} className="menu-right" /> : null}
                      onClick={pick(() => { setComposer({ mode: m.id }); openDesignerCorner('create'); })}
                    />
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="control-center-sep" />
          <Row
            icon={<Bot size={16} />}
            label="Agent"
            active={mode === 'agent'}
            right={mode === 'agent' ? <Check size={14} className="menu-right" /> : null}
            onClick={pick(() => { setComposer({ mode: 'agent' }); openDesignerCorner('chat'); })}
          />

          <div className={`control-center-group ${expanded === 'spaces' ? 'is-open' : ''}`}>
            <button
              type="button"
              className="composer-options-file control-center-group-head"
              aria-expanded={expanded === 'spaces'}
              onClick={() => setExpanded((v) => (v === 'spaces' ? null : 'spaces'))}
            >
              <LayoutGrid size={16} />
              <span className="truncate">Spaces</span>
              {expanded === 'spaces' ? <ChevronDown size={14} className="menu-right" /> : <ChevronRight size={14} className="menu-right" />}
            </button>
            {expanded === 'spaces' ? (
              <div className="control-center-group-body">
                {activeSpaces.map((s) => {
                  const on = s.id === activeSpace && (s.id !== 'designer' || toolsShown);
                  return (
                    <Row
                      key={s.id}
                      icon={<s.icon size={16} />}
                      label={s.label}
                      active={on}
                      right={on ? <Check size={14} className="menu-right" /> : null}
                      onClick={pick(() => {
                        if (s.id === 'omni') {
                          openOmni();
                        } else {
                          setUi({ workspace: s.id, home: false, space: undefined, omni: false, ...(s.id === 'designer' ? { designerDock: 'tools' as const } : {}) });
                        }
                      })}
                    />
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>
      </Popover>
    </>
  );
}
