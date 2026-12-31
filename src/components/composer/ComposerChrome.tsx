import { useEffect, useState, type ReactNode } from 'react';
import { ArrowUp, ChevronDown, CircleAlert, CircleStop, Info, SlidersHorizontal, TriangleAlert, X } from '../ui/icons';
import { dismissAlert, useAlerts } from '../../engine/alerts';
import { activeKit } from '../../engine/activeKit';
import { skillById, workflowById } from '../../engine/skills';
import { useStore } from '../../store/store';
import { Popover, PopoverHeader, usePopover } from '../ui/Popover';
import { AgentControls, AgentMode } from './AgentControls';
import { AgentModelControls } from './AgentModelControls';
import { MediaControls, ModelChip } from './MediaControls';
import { ScrollRail } from './ScrollRail';
import { StyleStripContent, StyleTabButton } from './StyleChip';
import { WebToggle } from './WebToggle';

export function AgentSend({ busy, canSend, submit, stop }: { busy: boolean; canSend: boolean; submit: () => void; stop: () => void }) {
  return busy ? (
    <button type="button" className="send-btn is-stop" onClick={stop} aria-label="Stop" data-tip="Stop the agent"><CircleStop size={16} /></button>
  ) : (
    <button type="button" className="send-btn is-agent" disabled={!canSend} onClick={submit} aria-label="Send" data-tip="Send (Enter)"><ArrowUp size={16} strokeWidth={2.2} /></button>
  );
}

/** The settings of the mode just above the prompt: 3 clean pills in Agent mode, or ScrollRail fallback. */
export function ComposerStrip({ target, chatNodeId, startSlot, endSlot }: { /** What a generation lands on, when the workspace has a choice. */ target?: ReactNode; /** The chat this composer belongs to: its recipient is the agent whose model it shows. */ chatNodeId?: string; startSlot?: ReactNode; endSlot?: ReactNode }) {
  const mode = useStore((s) => s.composer.mode);
  const workspace = useStore((s) => s.ui.workspace);
  const skillId = useStore((s) => s.composer.skillId);
  const workflowId = useStore((s) => s.composer.workflowId);
  const styleId = useStore((s) => s.composer.styleId);
  const panel = useStore((s) => s.ui.panel);
  const kit = useStore(activeKit);
  const [styleTab, setStyleTab] = useState(false);
  const optionsPop = usePopover();
  const closeOptions = optionsPop.close;
  useEffect(() => {
    if (panel) {
      setStyleTab(false);
      closeOptions();
    }
  }, [panel, closeOptions]);
  const agent = mode === 'agent', designer = workspace === 'designer';
  const supportsStyle = agent || mode === 'image' || mode === 'video';
  const showStyleOnly = supportsStyle && styleTab;
  const activeCount = (kit ? 1 : 0) + (skillById(skillId) ? 1 : 0) + (workflowById(workflowId) ? 1 : 0) + (styleId ? 1 : 0);

  if (agent) {
    return (
      <>
        <div className="composer-media-bar is-agent-bar" aria-label="Mode settings" role="group">
          <div className="composer-agent-start">
            {startSlot}
            {designer ? null : <AgentMode />}
            <WebToggle />
          </div>
          <div className="composer-agent-end">
          <button
            ref={optionsPop.ref}
            type="button"
            className={`media-capsule-btn agent-options-btn${optionsPop.open ? ' is-open' : ''}`}
            aria-label={activeCount ? `Presets · ${activeCount} active` : 'Presets'}
            aria-haspopup="dialog"
            aria-expanded={optionsPop.open}
            onClick={optionsPop.toggle}
          >
            <SlidersHorizontal size={14} />
            <span>Presets</span>
            {activeCount > 0 ? <span className="media-capsule-count num">· {activeCount}</span> : null}
            <ChevronDown size={12} />
          </button>
          <Popover
            open={optionsPop.open}
            anchor={optionsPop.ref}
            onClose={() => { setStyleTab(false); optionsPop.close(); }}
            placement="top-start"
            align="end"
            width={260}
            label="Creative presets"
            className="agent-options-pop"
          >
            <PopoverHeader title="Presets" />
            <div className="agent-options-pop-body">
              <AgentControls showMode={false} activeOnly={false} onPicked={() => { setStyleTab(false); optionsPop.close(); }} />
              {supportsStyle ? (
                showStyleOnly ? (
                  <>
                    <StyleTabButton open onToggle={() => setStyleTab(false)} />
                    <StyleStripContent />
                  </>
                ) : (
                  <StyleTabButton open={false} onToggle={() => setStyleTab(true)} />
                )
              ) : null}
              {target}
            </div>
          </Popover>
          {designer ? null : <AgentModelControls chatNodeId={chatNodeId} />}
          {endSlot}
        </div>
      </div>
      </>
    );
  }

  return <div className="composer-strip" aria-label="Mode settings" role="group">
    <ScrollRail backLabel="Previous settings" onLabel="More settings">
      {showStyleOnly ? (
        <>
          <StyleTabButton open onToggle={() => setStyleTab(false)} />
          <StyleStripContent />
        </>
      ) : (
        <>
          <MediaControls kind={mode} showModel={false} />
          {supportsStyle ? <StyleTabButton open={false} onToggle={() => setStyleTab(true)} /> : null}
          {target}
        </>
      )}
    </ScrollRail>
    <div className="composer-strip-end">
      <ModelChip kind={mode} />
    </div>
  </div>;
}

/** Warnings right above the prompt box (no credit, a switched model, agent errors), until closed. */
export function ComposerAlerts() {
  const alerts = useAlerts((s) => s.alerts);
  if (!alerts.length) return null;
  return (
    <div className="composer-alerts" role="status">
      {alerts.map((a) => {
        const Icon = a.level === 'error' ? CircleAlert : a.level === 'warn' ? TriangleAlert : Info;
        return (
          <div key={a.id} className={`composer-alert is-${a.level}`}>
            <Icon size={14} />
            <span className="composer-alert-text">{a.text}</span>
            {a.actions?.map((x) => (
              <button key={x.label} type="button" className="notice-retry" onClick={x.run}>
                {x.label}
              </button>
            ))}
            <button type="button" className="composer-alert-close" aria-label="Close" onClick={() => dismissAlert(a.id)}>
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
