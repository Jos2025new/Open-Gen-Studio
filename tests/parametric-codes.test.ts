import { describe, expect, it } from 'vitest';
import { encodeQr } from '../src/engine/design/codes/qrEncoder';
import { computeGs1CheckDigit, encodeBarcode } from '../src/engine/design/codes/barcodeEncoder';
import { buildQrPayload, DEFAULT_QR_PAYLOAD_FIELDS } from '../src/engine/design/codes/payloads';
import {
  auditBarcodeScannability,
  auditQrScannability,
  barcodeToShapes,
  DEFAULT_BARCODE_PARAMS,
  DEFAULT_QR_PARAMS,
  qrToShapes,
  renderBarcodeSvg,
  renderQrSvg,
} from '../src/engine/design/codes/codeRender';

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
        expect(shapes.length).toBe(2); // background rect + compound QR path
        expect(shapes[1].type).toBe('path');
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
});
