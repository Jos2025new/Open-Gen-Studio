import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Grid2X2, Plus, Sparkles, Type as TypeIcon } from '../ui/icons';
import { Button } from '../ui/primitives';
import type { DesignDoc } from '../../engine/types';
import { activeLayer } from '../../engine/design/doc';
import { DEFAULT_BARCODE_PARAMS, DEFAULT_QR_PARAMS, insertBarcodeToDoc, insertQrToDoc } from '../../engine/design/codes/codeRender';
import { toast } from '../../store/store';
import { subscribeInspectorIntent } from './inspectorBus';
import { AiOpsModule } from './PanelExtraModules';
import { TypePanelModule } from './TypePanelModule';
import './ParametricStudios.css';

type ToolTab = 'all' | 'ai' | 'type' | 'codes';

const PILLS: ReadonlyArray<{ id: ToolTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'ai', label: 'AI Tools' },
  { id: 'type', label: 'Type Studio' },
  { id: 'codes', label: 'QR & Barcode' },
];

function QuickCodesSection({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const [qrValue, setQrValue] = useState(DEFAULT_QR_PARAMS.data);
  const [bcValue, setBcValue] = useState(DEFAULT_BARCODE_PARAMS.data);
  const layer = activeLayer(doc);
  const activeCodeSpec = layer?.type === 'vector' ? layer.codeSpec : undefined;

  const openStudio = (layerId?: string) =>
    window.dispatchEvent(new CustomEvent('ogs:designer-codes', { detail: layerId ? { layerId } : undefined }));

  return (
    <div className="form-stack" data-testid="tools-codes-section">
      {activeCodeSpec && layer && (
        <div className="panel-props-delegated">
          <span>{activeCodeSpec.kind === 'qr' ? 'Active QR Code' : `Active ${String(activeCodeSpec.params.symbology ?? '1D').toUpperCase()}`}</span>
          <button type="button" className="link" onClick={() => openStudio(layer.id)}>Edit parameters</button>
        </div>
      )}

      <div className="pstudio-group">
        <div className="pstudio-group-head">
          <span className="pstudio-group-title">Quick QR Code</span>
        </div>
        <input
          className="pstudio-input"
          aria-label="Quick QR payload"
          value={qrValue}
          placeholder="https://example.com"
          onChange={(e) => setQrValue(e.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          icon={Plus}
          disabled={!qrValue.trim()}
          onClick={() => {
            try {
              insertQrToDoc(sessionId, doc.id, { ...DEFAULT_QR_PARAMS, data: qrValue.trim() });
              toast('QR vector layer added to canvas.');
            } catch (err) {
              toast(err instanceof Error ? err.message : String(err), 'error');
            }
          }}
        >
          Insert QR
        </Button>
      </div>

      <div className="pstudio-group">
        <div className="pstudio-group-head">
          <span className="pstudio-group-title">Quick Barcode (Code 128)</span>
        </div>
        <input
          className="pstudio-input"
          aria-label="Quick Barcode value"
          value={bcValue}
          placeholder="OGS-2026-001"
          onChange={(e) => setBcValue(e.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          icon={Plus}
          disabled={!bcValue.trim()}
          onClick={() => {
            try {
              insertBarcodeToDoc(sessionId, doc.id, { ...DEFAULT_BARCODE_PARAMS, data: bcValue.trim() });
              toast('Barcode vector layer added to canvas.');
            } catch (err) {
              toast(err instanceof Error ? err.message : String(err), 'error');
            }
          }}
        >
          Insert Barcode
        </Button>
      </div>

      <Button size="sm" variant="primary" icon={Grid2X2} onClick={() => openStudio(activeCodeSpec && layer ? layer.id : undefined)}>
        Open QR &amp; Barcode Studio
      </Button>
    </div>
  );
}

/**
 * Unified "Tools" right-panel hub: pill-navigable & collapsible sections for
 * AI Tools, Type Studio, and QR & Barcode Studio.
 */
export function SpecializedToolsModule({ sessionId, doc }: { sessionId: string; doc: DesignDoc }) {
  const [tab, setTab] = useState<ToolTab>('all');
  const [open, setOpen] = useState<Record<'ai' | 'type' | 'codes', boolean>>({
    ai: true,
    type: false,
    codes: false,
  });

  useEffect(() => {
    return subscribeInspectorIntent('ai', () => {
      setOpen((prev) => ({ ...prev, ai: true }));
      setTab((cur) => (cur === 'type' || cur === 'codes' ? 'ai' : cur));
    });
  }, []);

  const toggle = (key: 'ai' | 'type' | 'codes') =>
    setOpen((prev) => ({ ...prev, [key]: !prev[key] }));

  const showSection = (key: 'ai' | 'type' | 'codes') => tab === 'all' || tab === key;
  const isExpanded = (key: 'ai' | 'type' | 'codes') => (tab === key ? true : open[key]);

  return (
    <div className="panel-extra-pad form-stack" data-testid="specialized-tools-module">
      <div className="pstudio-pill-bar" role="tablist" aria-label="Tools categories">
        {PILLS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="tab"
            aria-selected={tab === p.id}
            className={`pstudio-pill${tab === p.id ? ' is-active' : ''}`}
            onClick={() => setTab(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      {showSection('ai') && (
        <div className="pstudio-accordion" data-testid="tools-section-ai">
          {tab === 'all' && (
            <button type="button" className="pstudio-accordion-head" aria-expanded={isExpanded('ai')} onClick={() => toggle('ai')}>
              <span className="pstudio-row">
                <Sparkles size={13} />
                <span>AI Tools</span>
              </span>
              {isExpanded('ai') ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          )}
          {isExpanded('ai') && (
            <div className="pstudio-accordion-body">
              <AiOpsModule sessionId={sessionId} doc={doc} />
            </div>
          )}
        </div>
      )}

      {showSection('type') && (
        <div className="pstudio-accordion" data-testid="tools-section-type">
          {tab === 'all' && (
            <button type="button" className="pstudio-accordion-head" aria-expanded={isExpanded('type')} onClick={() => toggle('type')}>
              <span className="pstudio-row">
                <TypeIcon size={13} />
                <span>Type Studio</span>
              </span>
              {isExpanded('type') ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          )}
          {isExpanded('type') && (
            <div className="pstudio-accordion-body">
              <TypePanelModule sessionId={sessionId} doc={doc} />
            </div>
          )}
        </div>
      )}

      {showSection('codes') && (
        <div className="pstudio-accordion" data-testid="tools-section-codes">
          {tab === 'all' && (
            <button type="button" className="pstudio-accordion-head" aria-expanded={isExpanded('codes')} onClick={() => toggle('codes')}>
              <span className="pstudio-row">
                <Grid2X2 size={13} />
                <span>QR &amp; Barcode</span>
              </span>
              {isExpanded('codes') ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
            </button>
          )}
          {isExpanded('codes') && (
            <div className="pstudio-accordion-body">
              <QuickCodesSection sessionId={sessionId} doc={doc} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
