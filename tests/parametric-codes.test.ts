import { describe, expect, it } from 'vitest';
import { encodeQr } from '../src/engine/design/codes/qrEncoder';
import { computeGs1CheckDigit, encodeBarcode } from '../src/engine/design/codes/barcodeEncoder';
import { buildQrPayload, DEFAULT_QR_PAYLOAD_FIELDS } from '../src/engine/design/codes/payloads';
import { decodeBarcode1DFromImageData, decodeOgsSvgCode, parseQrPayloadToFields } from '../src/engine/design/codes/codeImport';
import {
  auditBarcodeScannability,
  auditQrScannability,
  barcodeToShapes,
  DEFAULT_BARCODE_PARAMS,
  DEFAULT_QR_PARAMS,
  insertBarcodeToDoc,
  insertQrToDoc,
  isSafeLogoDataUrl,
  qrToShapes,
  renderBarcodeSvg,
  renderQrSvg,
  updateBarcodeLayer,
  updateQrLayer,
} from '../src/engine/design/codes/codeRender';
import { patchLayer, undoDoc } from '../src/engine/design/actions';
import { cloneLayer, createDoc } from '../src/engine/design/doc';
import { addDoc, getDoc } from '../src/engine/design/docActions';
import { openHistoryGroup } from '../src/engine/design/history';
import { MAX_PATH_LENGTH, parsePath } from '../src/engine/design/path';
import { useStore } from '../src/store/store';
import type { TextLayer, VectorLayer } from '../src/engine/types';

describe('ISO/IEC 18004 QR Encoder & Parametric Renderer', () => {
  it('encodes short UTF-8 payload into valid version 1 matrix with 3 finder patterns', () => {
    const qr = encodeQr('HELLO', 'M');
    expect(qr.version).toBe(1);
    expect(qr.size).toBe(21);
    // Top-left finder center (3,3) and corners (0,0), (6,6) must be dark
    expect(qr.modules[3][3]).toBe(true);
    expect(qr.modules[0][0]).toBe(true);
    expect(qr.modules[1][1]).toBe(false);
    // Top-right and bottom-left finder centers
    expect(qr.modules[3][qr.size - 4]).toBe(true);
    expect(qr.modules[qr.size - 4][3]).toBe(true);
    // Timing pattern alternates
    expect(qr.modules[6][8]).toBe(true);
    expect(qr.modules[6][9]).toBe(false);
  });

  it('scales version automatically for longer payloads and supports all ECC levels', () => {
    const longText = 'https://id.gs1.org/01/09506000134352/10/BATCH-2026-XYZ/21/SERIAL-99887766?17=271231';
    const qrL = encodeQr(longText, 'L');
    const qrH = encodeQr(longText, 'H');
    expect(qrH.version).toBeGreaterThanOrEqual(qrL.version);
    expect(qrH.size).toBe(qrH.version * 4 + 17);
  });

  it('rejects payloads exceeding maximum QR v40 capacity', () => {
    expect(() => encodeQr('A'.repeat(4000), 'H')).toThrow(/exceeds maximum capacity/i);
  });

  it('renders parametric SVG and native OGS vector shapes for all module & corner styles', () => {
    for (const moduleStyle of ['square', 'rounded', 'dots', 'diamond'] as const) {
      for (const cornerStyle of ['square', 'rounded', 'dot'] as const) {
        const params = { ...DEFAULT_QR_PARAMS, moduleStyle, cornerStyle, data: 'https://ogs.test' };
        const { svg, audit } = renderQrSvg(params);
        expect(svg).toContain('<svg ');
        expect(svg).toContain('<path d="M ');
        expect(audit.ok).toBe(true);
        const { shapes } = qrToShapes(params, 100, 50);
        expect(shapes.length).toBeGreaterThanOrEqual(2); // background rect + 1+ chunked QR paths (<= MAX_PATH_LENGTH)
        expect(shapes[0].type).toBe('rect');
        expect(shapes[1].type).toBe('path');
        for (const s of shapes.slice(1)) {
          expect(s.type).toBe('path');
          expect(s.d!.length).toBeLessThanOrEqual(MAX_PATH_LENGTH);
        }
        expect(shapes[1].x).toBe(100);
        expect(shapes[1].y).toBe(50);
      }
    }
  });

  it('flags scannability warnings for low contrast, small quiet zone, and logo with low ECC', () => {
    const bad = auditQrScannability({
      ...DEFAULT_QR_PARAMS,
      fgColor: '#aaaaaa',
      bgColor: '#cccccc',
      quietZone: 1,
      logoDataUrl: 'data:image/png;base64,AAAA',
      logoScale: 0.25,
      ecc: 'L',
    });
    expect(bad.ok).toBe(false);
    expect(bad.warnings.length).toBeGreaterThanOrEqual(3);
  });
});

describe('1D ISO/GS1 Barcodes & Payload Builders', () => {
  it('computes GS1 Mod-10 check digits and encodes EAN-13, UPC-A, ITF-14, Code 128, Code 39', () => {
    expect(computeGs1CheckDigit('590123412345')).toBe(7);
    const ean = encodeBarcode('ean13', '590123412345');
    expect(ean.checkDigit).toBe('7');
    expect(ean.totalModules).toBe(95);

    const upc = encodeBarcode('upca', '03600029145');
    expect(upc.checkDigit).toBe('2');
    expect(upc.totalModules).toBe(95);

    const itf = encodeBarcode('itf14', '0001234560001');
    expect(itf.bearerBox).toBe(true);
    expect(itf.bars.length).toBeGreaterThan(20);

    const c128 = encodeBarcode('code128', 'OGS-2026-001');
    expect(c128.bars.length).toBeGreaterThan(15);

    const c39 = encodeBarcode('code39', 'STUDIO-42');
    expect(c39.displayText).toBe('*STUDIO-42*');
  });

  it('rejects invalid check digits and unsupported characters', () => {
    expect(() => encodeBarcode('ean13', '5901234123450')).toThrow(/check digit/i);
    expect(() => encodeBarcode('upca', '036000291459')).toThrow(/check digit/i);
    expect(() => encodeBarcode('code39', 'bad_char!')).toThrow(/does not support/i);
    expect(() => encodeBarcode('code128', '')).toThrow(/at least 1/i);
  });

  it('renders barcode SVG, shapes, and scannability audit', () => {
    const { svg, audit } = renderBarcodeSvg(DEFAULT_BARCODE_PARAMS);
    expect(svg).toContain('<svg ');
    expect(svg).toContain(DEFAULT_BARCODE_PARAMS.data);
    expect(audit.ok).toBe(true);

    const { shapes } = barcodeToShapes(DEFAULT_BARCODE_PARAMS, 20, 30);
    expect(shapes.length).toBe(2);
    expect(shapes[1].type).toBe('path');

    const warn = auditBarcodeScannability({ ...DEFAULT_BARCODE_PARAMS, quietZone: 2, barHeight: 20 });
    expect(warn.ok).toBe(false);
    expect(warn.warnings.length).toBeGreaterThanOrEqual(2);
  });

  it('builds standards-compliant Wi-Fi, vCard 3.0, Email, and GS1 Digital Link payloads', () => {
    const wifi = buildQrPayload('wifi', { ...DEFAULT_QR_PAYLOAD_FIELDS, wifiSsid: 'My;Net', wifiPassword: 'p:w', wifiHidden: true });
    expect(wifi).toBe('WIFI:T:WPA;S:My\\;Net;P:p\\:w;H:true;;');

    const gs1 = buildQrPayload('gs1', {
      ...DEFAULT_QR_PAYLOAD_FIELDS,
      gs1Domain: 'https://id.brand.test/',
      gs1Gtin: '09506000134352',
      gs1Lot: 'L42',
      gs1Serial: 'S99',
      gs1Expiry: '271231',
    });
    expect(gs1).toBe('https://id.brand.test/01/09506000134352/10/L42/21/S99?17=271231');

    const vcard = buildQrPayload('vcard', DEFAULT_QR_PAYLOAD_FIELDS);
    expect(vcard).toContain('BEGIN:VCARD');
    expect(vcard).toContain('VERSION:3.0');
  });

  it('auto-detects and round-trips external OGS SVGs (including external color edits) and 1D barcode bitmaps', () => {
    // 1. OGS SVG lossless round-trip + external fill edit detection
    const { svg: bcSvg } = renderBarcodeSvg({
      ...DEFAULT_BARCODE_PARAMS,
      symbology: 'ean13',
      data: '590123412345',
      textSize: 18,
      textPosition: 'top',
      plateRadius: 10,
      barWidthRatio: 0.92,
    });
    const externallyEdited = bcSvg.replace('fill="#111827"', 'fill="#0f766e"');
    const restored = decodeOgsSvgCode(externallyEdited);
    expect(restored?.mode).toBe('barcode');
    expect(restored?.symbology).toBe('ean13');
    expect(restored?.barcodeParams?.fgColor).toBe('#0f766e');
    expect(restored?.barcodeParams?.textSize).toBe(18);
    expect(restored?.barcodeParams?.textPosition).toBe('top');
    expect(restored?.barcodeParams?.plateRadius).toBe(10);

    // 2. Pure-TS 1D scanline decoder on synthesized pixel bitmaps (EAN-13, UPC-A, Code 128, Code 39)
    const rasterize1D = (sym: 'ean13' | 'upca' | 'code128' | 'code39', val: string) => {
      const bc = encodeBarcode(sym, val);
      const scale = 3;
      const qz = 10;
      const w = (bc.totalModules + qz * 2) * scale;
      const h = 40;
      const rgba = new Uint8ClampedArray(w * h * 4).fill(255);
      for (const bar of bc.bars) {
        const x0 = (qz + bar.x) * scale;
        const x1 = (qz + bar.x + bar.w) * scale;
        for (let y = 5; y < 35; y++) {
          for (let x = x0; x < x1; x++) {
            const idx = (y * w + x) * 4;
            rgba[idx] = 0; rgba[idx + 1] = 0; rgba[idx + 2] = 0;
          }
        }
      }
      return decodeBarcode1DFromImageData(rgba, w, h);
    };

    expect(rasterize1D('ean13', '590123412345')).toMatchObject({ mode: 'barcode', symbology: 'ean13', rawValue: '5901234123457' });
    expect(rasterize1D('upca', '03600029145')).toMatchObject({ mode: 'barcode', symbology: 'upca', rawValue: '036000291452' });
    expect(rasterize1D('code128', 'OGS-2026')).toMatchObject({ mode: 'barcode', symbology: 'code128', rawValue: 'OGS-2026' });
    expect(rasterize1D('code39', 'HELLO-42')).toMatchObject({ mode: 'barcode', symbology: 'code39', rawValue: 'HELLO-42' });

    // 3. QR payload auto-classification
    expect(parseQrPayloadToFields('WIFI:T:WPA;S:Studio;P:secret;;')).toMatchObject({ kind: 'wifi', fields: { wifiSsid: 'Studio', wifiPassword: 'secret' } });
    expect(parseQrPayloadToFields('https://id.gs1.org/01/09506000134352/10/L42/21/S99?17=271231')).toMatchObject({ kind: 'gs1', fields: { gs1Gtin: '09506000134352', gs1Lot: 'L42', gs1Serial: 'S99', gs1Expiry: '271231' } });
  });

  it('syncs linked label TextLayer on updateBarcodeLayer (update, hide, re-show) and enforces ISO 15420 UPC-A tall bars', () => {
    // 1. ISO/IEC 15420 UPC-A tall bars: 10 extended bars (guards + 1st & last digits) even when showText=false
    const upc = encodeBarcode('upca', '03600029145');
    expect(upc.bars.filter((b) => b.tall)).toHaveLength(10);
    const upcNoText = barcodeToShapes({ ...DEFAULT_BARCODE_PARAMS, symbology: 'upca', data: '03600029145', showText: false });
    expect(upcNoText.totalH).toBeGreaterThan(DEFAULT_BARCODE_PARAMS.barHeight + 24);
    const upcWithText = barcodeToShapes({ ...DEFAULT_BARCODE_PARAMS, symbology: 'upca', data: '03600029145', showText: true, textGap: 2 });
    expect(upcWithText.textY - upcWithText.textSize).toBeGreaterThan(12 + DEFAULT_BARCODE_PARAMS.barHeight + 6);

    // 2. updateBarcodeLayer keeps sibling TextLayer synchronized
    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('Barcode Update Sync', 800, 600);
    addDoc(sid, doc);
    const ins = insertBarcodeToDoc(sid, doc.id, { ...DEFAULT_BARCODE_PARAMS, symbology: 'code128', data: 'OLD-001', showText: true });
    expect(ins.textLayerId).toBeDefined();

    // Update value + color -> linked TextLayer text & color must update
    const upd = updateBarcodeLayer(sid, doc.id, ins.layerId, {
      ...DEFAULT_BARCODE_PARAMS,
      symbology: 'ean13',
      data: '590123412345',
      fgColor: '#0f766e',
      showText: true,
    });
    const afterUpd = getDoc(sid, doc.id)!;
    const vecLayer = afterUpd.layers.find((l): l is VectorLayer => l.id === ins.layerId && l.type === 'vector')!;
    const txtLayer = afterUpd.layers.find((l): l is TextLayer => l.id === upd.textLayerId && l.type === 'text')!;
    expect(vecLayer.name).toBe('EAN13');
    expect(txtLayer.text).toBe('5 901234 123457');
    expect(txtLayer.color).toBe('#0f766e');

    // Toggle showText=false -> linked TextLayer removed
    updateBarcodeLayer(sid, doc.id, ins.layerId, { ...DEFAULT_BARCODE_PARAMS, symbology: 'ean13', data: '590123412345', showText: false });
    const afterHide = getDoc(sid, doc.id)!;
    expect(afterHide.layers.some((l) => l.id === upd.textLayerId)).toBe(false);

    // Toggle showText=true again -> linked TextLayer recreated with current payload
    const reshown = updateBarcodeLayer(sid, doc.id, ins.layerId, { ...DEFAULT_BARCODE_PARAMS, symbology: 'code39', data: 'BACK-99', showText: true });
    const afterShow = getDoc(sid, doc.id)!;
    const newTxt = afterShow.layers.find((l): l is TextLayer => l.id === reshown.textLayerId && l.type === 'text');
    expect(newTxt?.text).toBe('*BACK-99*');

    // Atomic 1-step undo: update OLD-123 -> NEW-42 -> single undoDoc reverts BOTH bars & label atomically
    const ins2 = insertBarcodeToDoc(sid, doc.id, { ...DEFAULT_BARCODE_PARAMS, symbology: 'code128', data: 'OLD-123', showText: true });
    updateBarcodeLayer(sid, doc.id, ins2.layerId, { ...DEFAULT_BARCODE_PARAMS, symbology: 'code128', data: 'NEW-42', showText: true });
    undoDoc(sid, doc.id);
    const afterUndo = getDoc(sid, doc.id)!;
    const vecReverted = afterUndo.layers.find((l): l is VectorLayer => l.id === ins2.layerId && l.type === 'vector')!;
    const txtReverted = afterUndo.layers.find((l): l is TextLayer => l.id === ins2.textLayerId && l.type === 'text')!;
    expect(vecReverted.codeSpec?.params.data).toBe('OLD-123');
    expect(txtReverted.text).toBe('OLD-123');

    // Lossless QR SVG round-trip preserves logoDataUrl + GS1 GTIN check digit audit warning
    const sampleLogo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const { svg: qrWithLogo } = renderQrSvg({ ...DEFAULT_QR_PARAMS, data: 'https://id.gs1.org/01/09506000134359', ecc: 'H', logoDataUrl: sampleLogo });
    const decodedQr = decodeOgsSvgCode(qrWithLogo);
    expect(decodedQr?.qrParams?.logoDataUrl).toBe(sampleLogo);
    const gs1Bad = auditQrScannability({ ...DEFAULT_QR_PARAMS, data: 'https://id.gs1.org/01/09506000134359' });
    expect(gs1Bad.ok).toBe(false);
    expect(gs1Bad.warnings.some((w) => /GTIN-14 check digit/i.test(w))).toBe(true);
  });

  it('keeps every QR shape under MAX_PATH_LENGTH, safely parses malformed URIs, sanitizes SVG metadata, and honors locked/clone/history contracts', () => {
    // 1. Complex v9+ QR (incl. 1200-byte ECC H dots) stays strictly below MAX_PATH_LENGTH in BOTH qrToShapes AND exported SVG <path>s
    const longData = 'https://opengeneration.studio/products/01/09506000134352/10/LOT2026/21/SERIAL-000123456';
    for (const moduleStyle of ['square', 'rounded', 'dots', 'diamond'] as const) {
      const { shapes } = qrToShapes({ ...DEFAULT_QR_PARAMS, data: longData, ecc: 'H', moduleStyle });
      const pathShapes = shapes.filter((s) => s.type === 'path');
      expect(pathShapes.length).toBeGreaterThanOrEqual(1);
      for (const ps of pathShapes) {
        expect(ps.d!.length).toBeLessThanOrEqual(MAX_PATH_LENGTH);
        expect('error' in parsePath(ps.d!)).toBe(false);
      }
    }
    const hugeSvg = renderQrSvg({ ...DEFAULT_QR_PARAMS, data: 'X'.repeat(1200), ecc: 'H', moduleStyle: 'dots' });
    expect(hugeSvg.qr.version).toBeGreaterThan(9);
    const svgPaths = [...hugeSvg.svg.matchAll(/<path\b[^>]*\bd="([^"]+)"/g)].map((m) => m[1]);
    expect(svgPaths.length).toBeGreaterThan(1);
    for (const d of svgPaths) {
      expect(d.length).toBeLessThanOrEqual(MAX_PATH_LENGTH);
      expect('error' in parsePath(d)).toBe(false);
    }

    // 2. Malformed % in mailto/GS1 never throws URIError; Wi-Fi SSID with "H:true" is not misparsed as hidden
    expect(() => parseQrPayloadToFields('mailto:100%test@example.com')).not.toThrow();
    expect(parseQrPayloadToFields('mailto:100%test@example.com').fields.emailTo).toBe('100%test@example.com');
    expect(() => parseQrPayloadToFields('https://id.gs1.org/01/09506000134352/10/LOT%ZZ')).not.toThrow();
    expect(parseQrPayloadToFields('WIFI:T:WPA;S:A H:true;P:secret;;').fields.wifiHidden).toBe(false);

    // 3. decodeOgsSvgCode sanitizes malicious meta, avoids double-invert on invertColors:true, ignores logo backdrop rect, blocks svg+xml logos
    const evilSvg = '<svg data-ogs-code="{&quot;mode&quot;:&quot;qr&quot;,&quot;qr&quot;:{&quot;data&quot;:&quot;hi&quot;,&quot;ecc&quot;:&quot;EVIL&quot;,&quot;size&quot;:-50,&quot;quietZone&quot;:999999}}"></svg>';
    const decEvil = decodeOgsSvgCode(evilSvg);
    expect(decEvil?.qrParams?.ecc).toBeUndefined();
    expect(decEvil?.qrParams?.size).toBe(64);
    expect(decEvil?.qrParams?.quietZone).toBe(16);
    expect(() => renderQrSvg({ ...DEFAULT_QR_PARAMS, ...decEvil?.qrParams })).not.toThrow();

    const invSvg = renderQrSvg({ ...DEFAULT_QR_PARAMS, data: 'INVERT-OK', fgColor: '#112233', bgColor: '#eeeeee', invertColors: true }).svg;
    const decInv = decodeOgsSvgCode(invSvg);
    expect(decInv?.qrParams?.fgColor).toBe('#112233');
    expect(decInv?.qrParams?.bgColor).toBe('#eeeeee');
    expect(decInv?.qrParams?.invertColors).toBe(true);

    const pngLogo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const noBgSvg = renderQrSvg({ ...DEFAULT_QR_PARAMS, data: 'NO-BG', showBackground: false, bgColor: '#123456', logoDataUrl: pngLogo }).svg;
    expect(decodeOgsSvgCode(noBgSvg)?.qrParams?.bgColor).toBe('#123456');
    expect(isSafeLogoDataUrl('data:image/svg+xml;base64,PHN2Zz48c2NyaXB0PmFsZXJ0KDEpPC9zY3JpcHQ+PC9zdmc+')).toBe(false);

    // 4. auditBarcodeScannability flags merged/unscannable bars when modW < 0.8px
    const cramped = auditBarcodeScannability({ ...DEFAULT_BARCODE_PARAMS, symbology: 'code128', data: 'A'.repeat(120), width: 120, quietZone: 24 });
    expect(cramped.ok).toBe(false);
    expect(cramped.warnings.some((w) => /Narrowest bar/i.test(w))).toBe(true);

    // 5. cloneLayer strips textLayerId; locked layers & locked linked text are protected; openHistoryGroup joins outer batch
    const sid = useStore.getState().activeSessionId;
    const doc = createDoc('Contracts', 800, 600);
    addDoc(sid, doc);

    const outer = openHistoryGroup(doc.id);
    const ins = insertBarcodeToDoc(sid, doc.id, { ...DEFAULT_BARCODE_PARAMS, symbology: 'code128', data: 'ORIG-1', showText: true });
    const qrIns = insertQrToDoc(sid, doc.id, { ...DEFAULT_QR_PARAMS, data: 'LOCK-QR' });
    outer.close();

    const cur = getDoc(sid, doc.id)!;
    const origLayer = cur.layers.find((l): l is VectorLayer => l.id === ins.layerId && l.type === 'vector')!;
    const cloned = cloneLayer(origLayer) as VectorLayer;
    expect(cloned.codeSpec?.kind).toBe('barcode');
    expect(cloned.codeSpec?.textLayerId).toBeUndefined();

    // Lock linked text -> updateBarcodeLayer rejects BOTH data change AND showText=false atomically (no desync!)
    patchLayer(sid, doc.id, ins.textLayerId!, { locked: true });
    expect(() => updateBarcodeLayer(sid, doc.id, ins.layerId, { ...DEFAULT_BARCODE_PARAMS, symbology: 'code128', data: 'NEW-42', showText: true })).toThrow(/locked/i);
    expect(() => updateBarcodeLayer(sid, doc.id, ins.layerId, { ...DEFAULT_BARCODE_PARAMS, symbology: 'code128', data: 'ORIG-1', showText: false })).toThrow(/locked/i);
    const afterReject = getDoc(sid, doc.id)!;
    const vecStill = afterReject.layers.find((l): l is VectorLayer => l.id === ins.layerId && l.type === 'vector')!;
    const txtStill = afterReject.layers.find((l): l is TextLayer => l.id === ins.textLayerId && l.type === 'text')!;
    expect(vecStill.codeSpec?.params.data).toBe('ORIG-1');
    expect(vecStill.codeSpec?.params.showText).toBe(true);
    expect(txtStill.text).toBe('ORIG-1');
    expect(txtStill.visible).toBe(true);

    // Lock barcode & QR layers -> update throws
    patchLayer(sid, doc.id, ins.textLayerId!, { locked: false });
    patchLayer(sid, doc.id, ins.layerId, { locked: true });
    patchLayer(sid, doc.id, qrIns.layerId, { locked: true });
    expect(() => updateBarcodeLayer(sid, doc.id, ins.layerId, { ...DEFAULT_BARCODE_PARAMS, data: 'BLOCKED' })).toThrow(/locked/i);
    expect(() => updateQrLayer(sid, doc.id, qrIns.layerId, { ...DEFAULT_QR_PARAMS, data: 'BLOCKED' })).toThrow(/locked/i);
  });
});
