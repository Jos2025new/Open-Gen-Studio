import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Plus, Trash2, Upload, X } from '../ui/icons';
import { Button, Segmented } from '../ui/primitives';
import { blobToDataUrl, downloadBlob } from '../../lib/media';
import { toast } from '../../store/store';
import { BARCODE_SYMBOLOGIES, type BarcodeSymbology } from '../../engine/design/codes/barcodeEncoder';
import {
  DEFAULT_BARCODE_PARAMS,
  DEFAULT_QR_PARAMS,
  insertBarcodeToDoc,
  insertQrToDoc,
  renderBarcodeSvg,
  renderQrSvg,
  type BarcodeRenderParams,
  type QrCornerStyle,
  type QrModuleStyle,
  type QrRenderParams,
} from '../../engine/design/codes/codeRender';
import {
  buildQrPayload,
  DEFAULT_QR_PAYLOAD_FIELDS,
  QR_PAYLOAD_KINDS,
  type QrPayloadFields,
  type QrPayloadKind,
} from '../../engine/design/codes/payloads';
import type { QrEccLevel } from '../../engine/design/codes/qrEncoder';
import './ParametricStudios.css';

interface CodeStudioModalProps {
  sessionId: string;
  docId: string;
  onClose: () => void;
}

export function CodeStudioModal({ sessionId, docId, onClose }: CodeStudioModalProps) {
  const [mode, setMode] = useState<'qr' | 'barcode'>('qr');
  const [payloadKind, setPayloadKind] = useState<QrPayloadKind>('url');
  const [fields, setFields] = useState<QrPayloadFields>(DEFAULT_QR_PAYLOAD_FIELDS);
  const [qrParams, setQrParams] = useState<QrRenderParams>(DEFAULT_QR_PARAMS);
  const [autoEccForLogo, setAutoEccForLogo] = useState(true);
  const [bcParams, setBcParams] = useState<BarcodeRenderParams>(DEFAULT_BARCODE_PARAMS);
  const logoInputRef = useRef<HTMLInputElement>(null);

  const resolvedQrData = useMemo(() => buildQrPayload(payloadKind, fields), [payloadKind, fields]);
  const effectiveQr: QrRenderParams = useMemo(() => {
    const ecc: QrEccLevel = qrParams.logoDataUrl && autoEccForLogo && (qrParams.ecc === 'L' || qrParams.ecc === 'M') ? 'H' : qrParams.ecc;
    return { ...qrParams, data: resolvedQrData, ecc };
  }, [qrParams, resolvedQrData, autoEccForLogo]);

  const preview = useMemo(() => {
    try {
      if (mode === 'qr') {
        const res = renderQrSvg(effectiveQr);
        return { svg: res.svg, audit: res.audit, meta: `ISO/IEC 18004 · v${res.qr.version} (${res.qr.size}×${res.qr.size}) · ECC ${res.qr.ecc}`, error: null as string | null };
      }
      const res = renderBarcodeSvg(bcParams);
      return { svg: res.svg, audit: res.audit, meta: `${res.barcode.symbology.toUpperCase()} · ${res.barcode.displayText}${res.barcode.checkDigit ? ` (check ${res.barcode.checkDigit})` : ''}`, error: null as string | null };
    } catch (err) {
      return { svg: '', audit: null, meta: '', error: err instanceof Error ? err.message : String(err) };
    }
  }, [mode, effectiveQr, bcParams]);

  const onAttachLogo = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast('Logo image exceeds 2 MB limit.', 'error');
      return;
    }
    try {
      const dataUrl = await blobToDataUrl(file);
      setQrParams((p) => ({ ...p, logoDataUrl: dataUrl }));
    } catch {
      toast('Could not read logo image.', 'error');
    }
  };

  const onInsert = () => {
    try {
      if (mode === 'qr') {
        insertQrToDoc(sessionId, docId, effectiveQr);
        toast('QR vector layer added to canvas.');
      } else {
        insertBarcodeToDoc(sessionId, docId, bcParams);
        toast('Barcode vector layer added to canvas.');
      }
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const onDownloadSvg = () => {
    if (!preview.svg) return;
    downloadBlob(new Blob([preview.svg], { type: 'image/svg+xml' }), mode === 'qr' ? 'qr-code.svg' : `${bcParams.symbology}-barcode.svg`);
  };

  const patchField = <K extends keyof QrPayloadFields>(k: K, v: QrPayloadFields[K]) =>
    setFields((prev) => ({ ...prev, [k]: v }));

  return (
    <div className="pstudio-dialog">
      <div className="pstudio-head">
        <div>
          <div className="pstudio-head-title">QR &amp; Barcode Studio</div>
          <div className="pstudio-head-sub">Attach · Design · Derive » Generate (ISO/IEC 18004 &amp; GS1)</div>
        </div>
        <div className="pstudio-row">
          <Segmented
            value={mode}
            onChange={(v) => setMode(v as 'qr' | 'barcode')}
            options={[{ value: 'qr', label: 'QR Code' }, { value: 'barcode', label: 'Barcode 1D' }]}
          />
          <Button size="sm" variant="ghost" aria-label="Close" onClick={onClose}><X size={15} /></Button>
        </div>
      </div>

      <div className="pstudio-body">
        <div className="pstudio-controls">
          {mode === 'qr' ? (
            <>
              <div className="pstudio-section">
                <div className="pstudio-section-title">1. Design · Payload</div>
                <select
                  className="pstudio-select"
                  aria-label="Payload template"
                  value={payloadKind}
                  onChange={(e) => setPayloadKind(e.target.value as QrPayloadKind)}
                >
                  {QR_PAYLOAD_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select>

                {payloadKind === 'url' && (
                  <input className="pstudio-input" value={fields.url} placeholder="https://example.com" onChange={(e) => patchField('url', e.target.value)} />
                )}
                {payloadKind === 'raw' && (
                  <textarea className="pstudio-textarea" value={fields.raw} placeholder="Any text or URI…" onChange={(e) => patchField('raw', e.target.value)} />
                )}
                {payloadKind === 'wifi' && (
                  <>
                    <input className="pstudio-input" value={fields.wifiSsid} placeholder="Network SSID" onChange={(e) => patchField('wifiSsid', e.target.value)} />
                    <input className="pstudio-input" value={fields.wifiPassword} placeholder="Password" onChange={(e) => patchField('wifiPassword', e.target.value)} />
                    <div className="pstudio-grid-2">
                      <select className="pstudio-select" value={fields.wifiAuth} onChange={(e) => patchField('wifiAuth', e.target.value as QrPayloadFields['wifiAuth'])}>
                        <option value="WPA">WPA / WPA2</option>
                        <option value="WEP">WEP</option>
                        <option value="nopass">Open</option>
                      </select>
                      <label className="pstudio-check">
                        <input type="checkbox" checked={fields.wifiHidden} onChange={(e) => patchField('wifiHidden', e.target.checked)} />
                        Hidden SSID
                      </label>
                    </div>
                  </>
                )}
                {payloadKind === 'vcard' && (
                  <>
                    <input className="pstudio-input" value={fields.vcardName} placeholder="Full name" onChange={(e) => patchField('vcardName', e.target.value)} />
                    <input className="pstudio-input" value={fields.vcardOrg} placeholder="Organization" onChange={(e) => patchField('vcardOrg', e.target.value)} />
                    <div className="pstudio-grid-2">
                      <input className="pstudio-input" value={fields.vcardPhone} placeholder="Phone" onChange={(e) => patchField('vcardPhone', e.target.value)} />
                      <input className="pstudio-input" value={fields.vcardEmail} placeholder="Email" onChange={(e) => patchField('vcardEmail', e.target.value)} />
                    </div>
                    <input className="pstudio-input" value={fields.vcardUrl} placeholder="Website URL (optional)" onChange={(e) => patchField('vcardUrl', e.target.value)} />
                  </>
                )}
                {payloadKind === 'email' && (
                  <>
                    <input className="pstudio-input" value={fields.emailTo} placeholder="recipient@example.com" onChange={(e) => patchField('emailTo', e.target.value)} />
                    <input className="pstudio-input" value={fields.emailSubject} placeholder="Subject" onChange={(e) => patchField('emailSubject', e.target.value)} />
                    <textarea className="pstudio-textarea" value={fields.emailBody} placeholder="Message body (optional)" onChange={(e) => patchField('emailBody', e.target.value)} />
                  </>
                )}
                {payloadKind === 'gs1' && (
                  <>
                    <input className="pstudio-input" value={fields.gs1Domain} placeholder="https://id.gs1.org" onChange={(e) => patchField('gs1Domain', e.target.value)} />
                    <input className="pstudio-input" value={fields.gs1Gtin} placeholder="GTIN-14 (01)" onChange={(e) => patchField('gs1Gtin', e.target.value)} />
                    <div className="pstudio-grid-2">
                      <input className="pstudio-input" value={fields.gs1Lot} placeholder="Lot / Batch (10)" onChange={(e) => patchField('gs1Lot', e.target.value)} />
                      <input className="pstudio-input" value={fields.gs1Expiry} placeholder="Expiry YYMMDD (17)" onChange={(e) => patchField('gs1Expiry', e.target.value)} />
                    </div>
                    <input className="pstudio-input" value={fields.gs1Serial} placeholder="Serial (21)" onChange={(e) => patchField('gs1Serial', e.target.value)} />
                  </>
                )}
              </div>

              <div className="pstudio-section">
                <div className="pstudio-section-title">2. Attach · Center Logo (SVG export)</div>
                <input ref={logoInputRef} type="file" accept="image/*,.svg" hidden onChange={(e) => void onAttachLogo(e)} />
                <div className="pstudio-row">
                  <Button size="sm" variant="ghost" onClick={() => logoInputRef.current?.click()}>
                    <Upload size={13} /> {qrParams.logoDataUrl ? 'Change logo' : 'Attach logo'}
                  </Button>
                  {qrParams.logoDataUrl && (
                    <Button size="sm" variant="ghost" onClick={() => setQrParams((p) => ({ ...p, logoDataUrl: undefined }))}>
                      <Trash2 size={13} /> Remove
                    </Button>
                  )}
                </div>
                {qrParams.logoDataUrl && (
                  <>
                    <label className="pstudio-slider-row">
                      <span>Logo scale</span>
                      <input type="range" min={10} max={30} value={Math.round(qrParams.logoScale * 100)} onChange={(e) => setQrParams((p) => ({ ...p, logoScale: Number(e.target.value) / 100 }))} />
                      <span className="pstudio-slider-val">{Math.round(qrParams.logoScale * 100)}%</span>
                    </label>
                    <label className="pstudio-check">
                      <input type="checkbox" checked={qrParams.hideDotsBehindLogo} onChange={(e) => setQrParams((p) => ({ ...p, hideDotsBehindLogo: e.target.checked }))} />
                      Clear modules behind logo
                    </label>
                    <label className="pstudio-check">
                      <input type="checkbox" checked={autoEccForLogo} onChange={(e) => setAutoEccForLogo(e.target.checked)} />
                      Auto-upgrade ECC to H for logo
                    </label>
                  </>
                )}
              </div>

              <div className="pstudio-section">
                <div className="pstudio-section-title">3. Derive · Parameters</div>
                <div className="pstudio-grid-2">
                  <select className="pstudio-select" aria-label="Module style" value={qrParams.moduleStyle} onChange={(e) => setQrParams((p) => ({ ...p, moduleStyle: e.target.value as QrModuleStyle }))}>
                    <option value="square">Modules: Square</option>
                    <option value="rounded">Modules: Rounded</option>
                    <option value="dots">Modules: Dots</option>
                    <option value="diamond">Modules: Diamond</option>
                  </select>
                  <select className="pstudio-select" aria-label="Corner style" value={qrParams.cornerStyle} onChange={(e) => setQrParams((p) => ({ ...p, cornerStyle: e.target.value as QrCornerStyle }))}>
                    <option value="square">Finders: Square</option>
                    <option value="rounded">Finders: Rounded</option>
                    <option value="dot">Finders: Circle</option>
                  </select>
                </div>
                <select className="pstudio-select" aria-label="Error correction" value={effectiveQr.ecc} onChange={(e) => setQrParams((p) => ({ ...p, ecc: e.target.value as QrEccLevel }))}>
                  <option value="L">ECC L (7% recovery)</option>
                  <option value="M">ECC M (15% recovery)</option>
                  <option value="Q">ECC Q (25% recovery)</option>
                  <option value="H">ECC H (30% recovery)</option>
                </select>
                <label className="pstudio-slider-row">
                  <span>Size</span>
                  <input type="range" min={128} max={1024} step={16} value={qrParams.size} onChange={(e) => setQrParams((p) => ({ ...p, size: Number(e.target.value) }))} />
                  <span className="pstudio-slider-val">{qrParams.size}</span>
                </label>
                <label className="pstudio-slider-row">
                  <span>Quiet zone</span>
                  <input type="range" min={0} max={8} value={qrParams.quietZone} onChange={(e) => setQrParams((p) => ({ ...p, quietZone: Number(e.target.value) }))} />
                  <span className="pstudio-slider-val">{qrParams.quietZone}m</span>
                </label>
                {qrParams.moduleStyle === 'rounded' && (
                  <label className="pstudio-slider-row">
                    <span>Roundness</span>
                    <input type="range" min={0} max={100} value={Math.round(qrParams.roundness * 100)} onChange={(e) => setQrParams((p) => ({ ...p, roundness: Number(e.target.value) / 100 }))} />
                    <span className="pstudio-slider-val">{Math.round(qrParams.roundness * 100)}%</span>
                  </label>
                )}
                <div className="pstudio-grid-2">
                  <label className="pstudio-color-row">
                    <input type="color" value={qrParams.fgColor} onChange={(e) => setQrParams((p) => ({ ...p, fgColor: e.target.value }))} />
                    <span>Foreground</span>
                  </label>
                  <label className="pstudio-color-row">
                    <input type="color" value={qrParams.bgColor} onChange={(e) => setQrParams((p) => ({ ...p, bgColor: e.target.value }))} />
                    <span>Background</span>
                  </label>
                </div>
                <label className="pstudio-check">
                  <input type="checkbox" checked={qrParams.showBackground} onChange={(e) => setQrParams((p) => ({ ...p, showBackground: e.target.checked }))} />
                  Include background plate
                </label>
                <label className="pstudio-check">
                  <input type="checkbox" checked={qrParams.invertColors} onChange={(e) => setQrParams((p) => ({ ...p, invertColors: e.target.checked }))} />
                  Invert colors
                </label>
              </div>
            </>
          ) : (
            <>
              <div className="pstudio-section">
                <div className="pstudio-section-title">1. Design · Symbology &amp; Value</div>
                <select
                  className="pstudio-select"
                  aria-label="Barcode symbology"
                  value={bcParams.symbology}
                  onChange={(e) => {
                    const sym = e.target.value as BarcodeSymbology;
                    const info = BARCODE_SYMBOLOGIES.find((s) => s.id === sym);
                    setBcParams((p) => ({ ...p, symbology: sym, data: info?.sample ?? p.data }));
                  }}
                >
                  {BARCODE_SYMBOLOGIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
                <div className="pstudio-head-sub">{BARCODE_SYMBOLOGIES.find((s) => s.id === bcParams.symbology)?.hint}</div>
                <input
                  className="pstudio-input"
                  aria-label="Barcode value"
                  value={bcParams.data}
                  onChange={(e) => setBcParams((p) => ({ ...p, data: e.target.value }))}
                />
              </div>

              <div className="pstudio-section">
                <div className="pstudio-section-title">2. Derive · Parameters</div>
                <label className="pstudio-slider-row">
                  <span>Width</span>
                  <input type="range" min={180} max={960} step={10} value={bcParams.width} onChange={(e) => setBcParams((p) => ({ ...p, width: Number(e.target.value) }))} />
                  <span className="pstudio-slider-val">{bcParams.width}</span>
                </label>
                <label className="pstudio-slider-row">
                  <span>Bar height</span>
                  <input type="range" min={40} max={280} step={5} value={bcParams.barHeight} onChange={(e) => setBcParams((p) => ({ ...p, barHeight: Number(e.target.value) }))} />
                  <span className="pstudio-slider-val">{bcParams.barHeight}</span>
                </label>
                <label className="pstudio-slider-row">
                  <span>Quiet zone</span>
                  <input type="range" min={0} max={20} value={bcParams.quietZone} onChange={(e) => setBcParams((p) => ({ ...p, quietZone: Number(e.target.value) }))} />
                  <span className="pstudio-slider-val">{bcParams.quietZone}m</span>
                </label>
                <label className="pstudio-slider-row">
                  <span>Roundness</span>
                  <input type="range" min={0} max={100} value={Math.round(bcParams.barRoundness * 100)} onChange={(e) => setBcParams((p) => ({ ...p, barRoundness: Number(e.target.value) / 100 }))} />
                  <span className="pstudio-slider-val">{Math.round(bcParams.barRoundness * 100)}%</span>
                </label>
                <div className="pstudio-grid-2">
                  <label className="pstudio-color-row">
                    <input type="color" value={bcParams.fgColor} onChange={(e) => setBcParams((p) => ({ ...p, fgColor: e.target.value }))} />
                    <span>Bars</span>
                  </label>
                  <label className="pstudio-color-row">
                    <input type="color" value={bcParams.bgColor} onChange={(e) => setBcParams((p) => ({ ...p, bgColor: e.target.value }))} />
                    <span>Background</span>
                  </label>
                </div>
                <label className="pstudio-check">
                  <input type="checkbox" checked={bcParams.showText} onChange={(e) => setBcParams((p) => ({ ...p, showText: e.target.checked }))} />
                  Human-readable text
                </label>
                <label className="pstudio-check">
                  <input type="checkbox" checked={bcParams.showBackground} onChange={(e) => setBcParams((p) => ({ ...p, showBackground: e.target.checked }))} />
                  Include background plate
                </label>
                <label className="pstudio-check">
                  <input type="checkbox" checked={bcParams.invertColors} onChange={(e) => setBcParams((p) => ({ ...p, invertColors: e.target.checked }))} />
                  Invert colors
                </label>
              </div>
            </>
          )}
        </div>

        <div className="pstudio-stage">
          {preview.error ? (
            <div className="pstudio-error">{preview.error}</div>
          ) : (
            <>
              <div className="pstudio-preview-box" dangerouslySetInnerHTML={{ __html: preview.svg }} />
              {preview.audit && (
                <div className={`pstudio-audit ${preview.audit.ok ? 'is-ok' : 'is-warn'}`}>
                  <div>
                    <strong>{preview.audit.ok ? 'Scan-ready' : 'Scan warning'}</strong> · Contrast {preview.audit.contrastRatio}:1 · {preview.meta}
                  </div>
                  {preview.audit.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="pstudio-foot">
        <Button size="sm" variant="ghost" disabled={!preview.svg} onClick={onDownloadSvg}>
          <Download size={14} /> Download SVG
        </Button>
        <div className="pstudio-row">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button size="sm" variant="primary" disabled={Boolean(preview.error)} onClick={onInsert}>
            <Plus size={14} /> Insert as Vector Layer
          </Button>
        </div>
      </div>
    </div>
  );
}
