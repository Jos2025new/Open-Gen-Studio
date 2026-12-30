import { useState, type ReactNode } from 'react';
import { saveKey } from '../../../engine/providerKeys';
import { toast } from '../../../store/store';
import { AccessBadge } from '../../ui/AccessBadge';
import { Button } from '../../ui/primitives';

/** Free-tier Tavily web search API key slot inside Settings -> Models & Access -> API keys. */
export function TavilyKeySection({ saved, renderEditor }: { saved: boolean; renderEditor: () => ReactNode }) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className="gw-row" data-tavily-row="editing">
        {renderEditor()}
        <div className="gw-form-actions">
          <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>
            {saved ? 'Done' : 'Cancel'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="acc-slot-row" data-provider-status="tavily">
      <div className="acc-slot-lead">
        <div className="acc-slot-main">
          <div className="acc-slot-title">
            <span className={`dot ${saved ? 'dot-ready' : 'dot-off'}`} role="img" aria-label={saved ? 'Connected' : 'Optional'} />
            <span className="prov-name">Tavily</span>
            <AccessBadge kind="free" />
            {saved ? <span className="acc-status is-standby">Connected</span> : null}
          </div>
          <span className="acc-slot-detail faint">Web search · Free tier 1 000/mes</span>
        </div>
      </div>
      <div className="gw-actions">
        <Button size="sm" variant={saved ? 'ghost' : 'secondary'} onClick={() => setEditing(true)}>
          {saved ? 'Replace' : 'Add key'}
        </Button>
        {saved ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              void saveKey('tavily', '');
              toast('Tavily disconnected', 'info');
            }}
          >
            Disconnect
          </Button>
        ) : null}
      </div>
    </div>
  );
}
