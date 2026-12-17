import { useState, type ReactNode } from 'react';
import { ArrowUp, CircleAlert, CircleStop, Info, TriangleAlert, X } from '../ui/icons';
import { dismissAlert, useAlerts } from '../../engine/alerts';
import { useStore } from '../../store/store';
import { AgentControls } from './AgentControls';
import { AgentModelControls } from './AgentModelControls';
import { MediaControls, ModelChip } from './MediaControls';
import { ScrollRail } from './ScrollRail';
import { StyleStripContent, StyleTabButton } from './StyleChip';

export function AgentSend({ busy, canSend, submit, stop }: { busy: boolean; canSend: boolean; submit: () => void; stop: () => void }) {
  return busy ? (
    <button type="button" className="send-btn is-stop" onClick={stop} aria-label="Stop" data-tip="Stop the agent"><CircleStop size={16} /></button>
  ) : (
    <button type="button" className="send-btn is-agent" disabled={!canSend} onClick={submit} aria-label="Send" data-tip="Send (Enter)"><ArrowUp size={16} strokeWidth={2.2} /></button>
  );
}

/** The settings of the mode just above the prompt, without a background: the model at the far end, the rest in a row that scrolls with « » when it does not fit. */
export function ComposerStrip({ target, chatNodeId }: { /** What a generation lands on, when the workspace has a choice. */ target?: ReactNode; /** The chat this composer belongs to: its recipient is the agent whose model it shows. */ chatNodeId?: string }) {
  const mode = useStore((s) => s.composer.mode);
  const workspace = useStore((s) => s.ui.workspace);
  const [styleTab, setStyleTab] = useState(false);
  const agent = mode === 'agent', designer = workspace === 'designer';
  const supportsStyle = agent || mode === 'image' || mode === 'video';
  const showStyleOnly = supportsStyle && styleTab;
  return <div className="composer-strip" aria-label="Mode settings" role="group">
    <ScrollRail backLabel="Previous settings" onLabel="More settings">
      {showStyleOnly ? (
        <>
          <StyleTabButton open onToggle={() => setStyleTab(false)} />
          <StyleStripContent />
        </>
      ) : (
        <>
          {agent ? <AgentControls showMode={!designer} activeOnly={false} /> : <MediaControls kind={mode} showModel={false} />}
          {supportsStyle ? <StyleTabButton open={false} onToggle={() => setStyleTab(true)} /> : null}
          {target}
        </>
      )}
    </ScrollRail>
    <div className="composer-strip-end">
      {agent ? (designer ? null : <AgentModelControls chatNodeId={chatNodeId} />) : <ModelChip kind={mode} />}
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
