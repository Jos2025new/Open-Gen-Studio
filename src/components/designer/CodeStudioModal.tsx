import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Download, Plus, Trash2, Upload, X } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';
import { InlineChoice, InlineColor, InlineSlider, InlineToggle } from './InlineControls';
import { blobToDataUrl, downloadBlob } from '../../lib/media';
import { toast } from '../../store/store';
import { importExternalCodeFile } from '../../engine/design/codes/codeImport';
import { BARCODE_SYMBOLOGIES, type BarcodeSymbology } from '../../engine/design/codes/barcodeEncoder';
import { getDoc } from '../../engine/design/docActions';
import {
  DEFAULT_BARCODE_PARAMS,
  DEFAULT_QR_PARAMS,
  insertBarcodeToDoc,
  insertQrToDoc,
  isSafeLogoDataUrl,
  renderBarcodeSvg,
  renderQrSvg,
  updateBarcodeLayer,
  updateQrLayer,
  type BarcodeRenderParams,
  type QrCornerStyle,
  type QrModuleStyle,
  type QrRenderParams,
} from '../../engine/design/codes/codeRender';
import {
  buildQrPayload,
  DEFAULT_QR_PAYLOAD_FIELDS,
  parseQrPayloadToFields,
  QR_PAYLOAD_KINDS,
  type QrPayloadFields,
  type QrPayloadKind,
} from '../../engine/design/codes/payloads';
import { encodeQr, type QrEccLevel } from '../../engine/design/codes/qrEncoder';
import './NewDocumentDialog.css';
import './ParametricStudios.css';

interface CodeStudioModalProps {
  sessionId: string;
  docId: string;
  editLayerId?: string;
  onClose: () => void;
}

const MODULE_OPTIONS: Array<{ value: QrModuleStyle; label: string }> = [
  { value: 'square', label: 'Square' },
  { value: 'rounded', label: 'Round' },
  { value: 'dots', label: 'Dots' },
  { value: 'diamond', label: 'Diamond' },
];

const CORNER_OPTIONS: Array<{ value: QrCornerStyle; label: string }> = [
  { value: 'square', label: 'Square' },
  { value: 'rounded', label: 'Round' },
  { value: 'dot', label: 'Circle' },
];

const ECC_OPTIONS: Array<{ value: QrEccLevel; label: string }> = [
  { value: 'L', label: 'L' },
  { value: 'M', label: 'M' },
  { value: 'Q', label: 'Q' },
  { value: 'H', label: 'H' },
];

export function CodeStudioModal({ sessionId, docId, editLayerId, onClose }: CodeStudioModalProps) {
  const initialSpec = useMemo(() => {
    if (!editLayerId) return null;
    const doc = getDoc(sessionId, docId);
    const layer = doc?.layers.find((l) => l.id === editLayerId);
    return layer?.type === 'vector' ? layer.codeSpec ?? null : null;
  }, [sessionId, docId, editLayerId]);

  const initialQrParsed = useMemo(() => {
    if (initialSpec?.kind !== 'qr' || typeof initialSpec.params.data !== 'string') return null;
    return parseQrPayloadToFields(initialSpec.params.data);
  }, [initialSpec]);

  const [mode, setMode] = useState<'qr' | 'barcode'>(() => initialSpec?.kind ?? 'qr');
  const [payloadKind, setPayloadKind] = useState<QrPayloadKind>(() => initialQrParsed?.kind ?? 'url');
  const [fields, setFields] = useState<QrPayloadFields>(() => ({ ...DEFAULT_QR_PAYLOAD_FIELDS, ...(initialQrParsed?.fields ?? {}) }));
  const [qrParams, setQrParams] = useState<QrRenderParams>(() =>
    initialSpec?.kind === 'qr' ? { ...DEFAULT_QR_PARAMS, ...(initialSpec.params as Partial<QrRenderParams>) } : DEFAULT_QR_PARAMS,
  );
  const [autoEccForLogo, setAutoEccForLogo] = useState(true);
  const [bcParams, setBcParams] = useState<BarcodeRenderParams>(() =>
    initialSpec?.kind === 'barcode' ? { ...DEFAULT_BARCODE_PARAMS, ...(initialSpec.params as Partial<BarcodeRenderParams>) } : DEFAULT_BARCODE_PARAMS,
  );
  const [importing, setImporting] = useState(false);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const codeImportRef = useRef<HTMLInputElement>(null);

  const onImportExternalCode = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.currentTarget.files?.[0];
    e.currentTarget.value = '';
    if (!file) return;
    try {
      setImporting(true);
      const decoded = await importExternalCodeFile(file);
      setMode(decoded.mode);
      if (decoded.mode === 'qr') {
        if (decoded.payloadKind) setPayloadKind(decoded.payloadKind);
        if (decoded.payloadFields) setFields({ ...DEFAULT_QR_PAYLOAD_FIELDS, ...decoded.payloadFields });
        if (decoded.qrParams) setQrParams({ ...DEFAULT_QR_PARAMS, ...decoded.qrParams });
        toast(`Detected QR (${decoded.source === 'ogs-svg' ? 'parametric SVG' : decoded.payloadKind ?? 'text'}): ${decoded.rawValue.slice(0, 40)}`);
      } else {
        if (decoded.barcodeParams) setBcParams({ ...DEFAULT_BARCODE_PARAMS, ...decoded.barcodeParams });
        toast(`Detected ${(decoded.symbology ?? 'barcode').toUpperCase()}: ${decoded.rawValue}`);
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setImporting(false);
    }
  };

  const resolvedQrData = useMemo(() => buildQrPayload(payloadKind, fields), [payloadKind, fields]);
  const effectiveQr: QrRenderParams = useMemo(() => {
    const ecc: QrEccLevel = qrParams.logoDataUrl && autoEccForLogo && (qrParams.ecc === 'L' || qrParams.ecc === 'M') ? 'H' : qrParams.ecc;
    return { ...qrParams, data: resolvedQrData, ecc };
  }, [qrParams, resolvedQrData, autoEccForLogo]);

  const encodedQr = useMemo(() => {
    if (mode !== 'qr') return { qr: null, error: null as string | null };
    if (!resolvedQrData.length) return { qr: null, error: 'QR payload cannot be empty.' };
    try {
      return { qr: encodeQr(resolvedQrData, effectiveQr.ecc), error: null as string | null };
    } catch (err) {
      return { qr: null, error: err instanceof Error ? err.message : String(err) };
    }
  }, [mode, resolvedQrData, effectiveQr.ecc]);

  const preview = useMemo(() => {
    try {
      if (mode === 'qr') {
        if (encodedQr.error || !encodedQr.qr) return { svg: '', audit: null, meta: '', error: encodedQr.error ?? 'QR payload cannot be empty.' };
        const res = renderQrSvg(effectiveQr, encodedQr.qr);
        return { svg: res.svg, audit: res.audit, meta: `ISO/IEC 18004 · v${res.qr.version} (${res.qr.size}×${res.qr.size}) · ECC ${res.qr.ecc}`, error: null as string | null };
      }
      const res = renderBarcodeSvg(bcParams);
      return { svg: res.svg, audit: res.audit, meta: `${res.barcode.symbology.toUpperCase()} · ${res.barcode.displayText}${res.barcode.checkDigit ? ` (check ${res.barcode.checkDigit})` : ''}`, error: null as string | null };
    } catch (err) {
      return { svg: '', audit: null, meta: '', error: err instanceof Error ? err.message : String(err) };
    }
  }, [mode, effectiveQr, encodedQr, bcParams]);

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
      if (!isSafeLogoDataUrl(dataUrl)) {
        toast('Logo must be a PNG, JPEG, WebP, or GIF image.', 'error');
        return;
      }
      setQrParams((p) => ({ ...p, logoDataUrl: dataUrl }));
    } catch {
      toast('Could not read logo image.', 'error');
    }
  };

  const canUpdate = Boolean(editLayerId && initialSpec && initialSpec.kind === mode);

  const onUpdateExisting = () => {
    if (!editLayerId) return;
    try {
      if (mode === 'qr') {
        updateQrLayer(sessionId, docId, editLayerId, effectiveQr);
        toast(effectiveQr.logoDataUrl ? 'QR layer updated (center logo is included in SVG export only).' : 'QR layer updated.');
      } else {
        updateBarcodeLayer(sessionId, docId, editLayerId, bcParams);
        toast('Barcode layer updated.');
      }
      onClose();
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const onInsert = () => {
    try {
      if (mode === 'qr') {
        insertQrToDoc(sessionId, docId, effectiveQr);
        toast(effectiveQr.logoDataUrl ? 'QR vector layer added (center logo is included in SVG export only).' : 'QR vector layer added to canvas.');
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
      <div className="new-doc-head">
        <div className="pstudio-title-group">
          <span className="pstudio-title">QR &amp; Barcodes</span>
          <div className="new-doc-mode-tabs" role="tablist" aria-label="Code type">
            <button type="button" role="tab" aria-selected={mode === 'qr'} className={`new-doc-mode-tab${mode === 'qr' ? ' is-active' : ''}`} onClick={() => setMode('qr')}>QR Code</button>
            <button type="button" role="tab" aria-selected={mode === 'barcode'} className={`new-doc-mode-tab${mode === 'barcode' ? ' is-active' : ''}`} onClick={() => setMode('barcode')}>Barcode 1D</button>
          </div>
        </div>
        <div className="pstudio-row">
          <input ref={codeImportRef} type="file" accept="image/*,.svg" hidden onChange={(e) => void onImportExternalCode(e)} />
          <Button size="sm" variant="secondary" icon={Upload} loading={importing} onClick={() => codeImportRef.current?.click()}>
            Import code
          </Button>
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
        </div>
      </div>

      <div className="pstudio-body">
        <div className="pstudio-controls">
          {mode === 'qr' ? (
            <>
              <div className="pstudio-group">
                <div className="pstudio-group-head">
                  <span className="pstudio-group-title">Payload</span>
                </div>
                <select className="pstudio-select" aria-label="Payload template" value={payloadKind} onChange={(e) => setPayloadKind(e.target.value as QrPayloadKind)}>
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
                    <InlineChoice label="Security" value={fields.wifiAuth} options={[{ value: 'WPA', label: 'WPA' }, { value: 'WEP', label: 'WEP' }, { value: 'nopass', label: 'Open' }]} onChange={(v) => patchField('wifiAuth', v)} />
                    <InlineToggle label="Hidden SSID" checked={fields.wifiHidden} onChange={(v) => patchField('wifiHidden', v)} />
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
                      <input className="pstudio-input" value={fields.gs1Lot} placeholder="Lot (10)" onChange={(e) => patchField('gs1Lot', e.target.value)} />
                      <input className="pstudio-input" value={fields.gs1Expiry} placeholder="Expiry YYMMDD" onChange={(e) => patchField('gs1Expiry', e.target.value)} />
                    </div>
                    <input className="pstudio-input" value={fields.gs1Serial} placeholder="Serial (21)" onChange={(e) => patchField('gs1Serial', e.target.value)} />
                  </>
                )}
              </div>

              <div className="pstudio-group">
                <div className="pstudio-group-head">
                  <span className="pstudio-group-title">Center Logo (PNG/JPG/WebP/GIF)</span>
                </div>
                <input ref={logoInputRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => void onAttachLogo(e)} />
                <div className="pstudio-row">
                  <Button size="sm" variant="secondary" icon={Upload} onClick={() => logoInputRef.current?.click()}>
                    {qrParams.logoDataUrl ? 'Change logo' : 'Attach logo'}
                  </Button>
                  {qrParams.logoDataUrl && (
                    <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setQrParams((p) => ({ ...p, logoDataUrl: undefined }))}>
                      Remove
                    </Button>
                  )}
                </div>
                {qrParams.logoDataUrl && (
                  <>
                    <InlineSlider label="Logo scale" value={qrParams.logoScale} min={0.1} max={0.3} step={0.01} scale={100} unit="%" onChange={(v) => setQrParams((p) => ({ ...p, logoScale: v }))} />
                    <InlineToggle label="Clear behind logo" checked={qrParams.hideDotsBehindLogo} onChange={(v) => setQrParams((p) => ({ ...p, hideDotsBehindLogo: v }))} />
                    <InlineToggle label="Auto ECC H" checked={autoEccForLogo} onChange={setAutoEccForLogo} />
                  </>
                )}
              </div>

              <div className="pstudio-group">
                <div className="pstudio-group-head">
                  <span className="pstudio-group-title">Parameters</span>
                </div>
                <InlineChoice label="Modules" value={qrParams.moduleStyle} options={MODULE_OPTIONS} onChange={(v) => setQrParams((p) => ({ ...p, moduleStyle: v }))} />
                <InlineChoice label="Finders" value={qrParams.cornerStyle} options={CORNER_OPTIONS} onChange={(v) => setQrParams((p) => ({ ...p, cornerStyle: v }))} />
                <InlineChoice
                  label="ECC"
                  value={effectiveQr.ecc}
                  options={ECC_OPTIONS}
                  onChange={(v) => {
                    if (qrParams.logoDataUrl && autoEccForLogo && (v === 'L' || v === 'M')) setAutoEccForLogo(false);
                    setQrParams((p) => ({ ...p, ecc: v }));
                  }}
                />
                <InlineSlider label="Size" value={qrParams.size} min={128} max={1024} step={16} unit="px" onChange={(v) => setQrParams((p) => ({ ...p, size: v }))} />
                <InlineSlider label="Quiet zone" value={qrParams.quietZone} min={0} max={8} step={1} unit="m" onChange={(v) => setQrParams((p) => ({ ...p, quietZone: v }))} />
                <InlineSlider label="Plate radius" value={qrParams.plateRadius ?? 0} min={0} max={32} step={1} unit="px" onChange={(v) => setQrParams((p) => ({ ...p, plateRadius: v }))} />
                {qrParams.moduleStyle === 'rounded' && (
                  <InlineSlider label="Roundness" value={qrParams.roundness} min={0} max={1} step={0.05} scale={100} unit="%" onChange={(v) => setQrParams((p) => ({ ...p, roundness: v }))} />
                )}
                <div className="pstudio-grid-2">
                  <InlineColor label="Ink" value={qrParams.fgColor} opaque onChange={(fgColor) => setQrParams((p) => ({ ...p, fgColor }))} />
                  <InlineColor label="Plate" value={qrParams.bgColor} opaque onChange={(bgColor) => setQrParams((p) => ({ ...p, bgColor }))} />
                </div>
                <InlineToggle label="Background plate" checked={qrParams.showBackground} onChange={(v) => setQrParams((p) => ({ ...p, showBackground: v }))} />
                <InlineToggle label="Invert colors" checked={qrParams.invertColors} onChange={(v) => setQrParams((p) => ({ ...p, invertColors: v }))} />
              </div>
            </>
          ) : (
            <>
              <div className="pstudio-group">
                <div className="pstudio-group-head">
                  <span className="pstudio-group-title">Symbology &amp; Value</span>
                </div>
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
                <span className="pstudio-sub">{BARCODE_SYMBOLOGIES.find((s) => s.id === bcParams.symbology)?.hint}</span>
                <input className="pstudio-input" aria-label="Barcode value" value={bcParams.data} onChange={(e) => setBcParams((p) => ({ ...p, data: e.target.value }))} />
              </div>

              <div className="pstudio-group">
                <div className="pstudio-group-head">
                  <span className="pstudio-group-title">Parameters</span>
                </div>
                <InlineSlider label="Width" value={bcParams.width} min={180} max={960} step={10} unit="px" onChange={(v) => setBcParams((p) => ({ ...p, width: v }))} />
                <InlineSlider label="Bar height" value={bcParams.barHeight} min={40} max={280} step={5} unit="px" onChange={(v) => setBcParams((p) => ({ ...p, barHeight: v }))} />
                <InlineSlider label="Bar width" value={bcParams.barWidthRatio ?? 1} min={0.7} max={1.05} step={0.01} scale={100} unit="%" onChange={(v) => setBcParams((p) => ({ ...p, barWidthRatio: v }))} />
                <InlineSlider label="Quiet zone" value={bcParams.quietZone} min={0} max={20} step={1} unit="m" onChange={(v) => setBcParams((p) => ({ ...p, quietZone: v }))} />
                <InlineSlider label="Vertical pad" value={bcParams.padY ?? 12} min={4} max={32} step={1} unit="px" onChange={(v) => setBcParams((p) => ({ ...p, padY: v }))} />
                <InlineSlider label="Roundness" value={bcParams.barRoundness} min={0} max={1} step={0.05} scale={100} unit="%" onChange={(v) => setBcParams((p) => ({ ...p, barRoundness: v }))} />
                <InlineSlider label="Plate radius" value={bcParams.plateRadius ?? 0} min={0} max={24} step={1} unit="px" onChange={(v) => setBcParams((p) => ({ ...p, plateRadius: v }))} />
                <div className="pstudio-grid-2">
                  <InlineColor label="Bars" value={bcParams.fgColor} opaque onChange={(fgColor) => setBcParams((p) => ({ ...p, fgColor }))} />
                  <InlineColor label="Plate" value={bcParams.bgColor} opaque onChange={(bgColor) => setBcParams((p) => ({ ...p, bgColor }))} />
                </div>
                <InlineToggle label="Human-readable text" checked={bcParams.showText} onChange={(v) => setBcParams((p) => ({ ...p, showText: v }))} />
                {bcParams.showText && (
                  <>
                    <InlineSlider label="Text size" value={bcParams.textSize ?? 14} min={10} max={28} step={1} unit="px" onChange={(v) => setBcParams((p) => ({ ...p, textSize: v }))} />
                    <InlineSlider label="Text gap" value={bcParams.textGap ?? 8} min={2} max={24} step={1} unit="px" onChange={(v) => setBcParams((p) => ({ ...p, textGap: v }))} />
                    <InlineChoice label="Position" value={bcParams.textPosition ?? 'bottom'} options={[{ value: 'bottom', label: 'Bottom' }, { value: 'top', label: 'Top' }]} onChange={(v) => setBcParams((p) => ({ ...p, textPosition: v }))} />
                    <InlineChoice label="Align" value={bcParams.textAlign ?? 'center'} options={[{ value: 'left', label: 'Left' }, { value: 'center', label: 'Center' }, { value: 'right', label: 'Right' }]} onChange={(v) => setBcParams((p) => ({ ...p, textAlign: v }))} />
                  </>
                )}
                <InlineToggle label="Background plate" checked={bcParams.showBackground} onChange={(v) => setBcParams((p) => ({ ...p, showBackground: v }))} />
                <InlineToggle label="Invert colors" checked={bcParams.invertColors} onChange={(v) => setBcParams((p) => ({ ...p, invertColors: v }))} />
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
                    <strong>{preview.audit.ok ? 'Checks passed' : 'Heuristic warning'}</strong> · Contrast {preview.audit.contrastRatio}:1 · {preview.meta}
                  </div>
                  {preview.audit.warnings.map((w, i) => <div key={i}>• {w}</div>)}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <div className="pstudio-foot">
        <Button size="sm" variant="ghost" icon={Download} disabled={!preview.svg} onClick={onDownloadSvg}>
          Download SVG
        </Button>
        <div className="pstudio-row">
          <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
          {canUpdate && (
            <Button size="sm" variant="secondary" icon={Plus} disabled={Boolean(preview.error)} onClick={onInsert}>
              Insert as New
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            icon={canUpdate ? undefined : Plus}
            disabled={Boolean(preview.error)}
            onClick={canUpdate ? onUpdateExisting : onInsert}
          >
            {canUpdate ? 'Update Layer' : 'Insert as Vector Layer'}
          </Button>
        </div>
      </div>
    </div>
  );
}
