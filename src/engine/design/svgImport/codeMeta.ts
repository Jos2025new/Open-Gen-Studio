import type { VectorLayer } from '../../types';
import type { BarcodeSymbology } from '../codes/barcodeEncoder';
import type { BarcodeRenderParams, QrRenderParams } from '../codes/codeRender';

const SAFE_LOGO_DATA_RE = /^data:image\/(?:png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i;

export function isSafeLogoDataUrl(url?: string): url is string {
  return typeof url === 'string' && SAFE_LOGO_DATA_RE.test(url.trim());
}

export interface DecodedLayerCodeMeta {
  codeSpec: NonNullable<VectorLayer['codeSpec']>;
  mode: 'qr' | 'barcode';
  rawValue: string;
  symbology?: BarcodeSymbology;
  qrParams?: Partial<QrRenderParams>;
  barcodeParams?: Partial<BarcodeRenderParams>;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,6}$/;
const QR_ECCS = new Set(['L', 'M', 'Q', 'H']);
const QR_MODULES = new Set(['square', 'rounded', 'dots', 'diamond']);
const QR_CORNERS = new Set(['square', 'rounded', 'dot']);
const BC_SYMS = new Set<BarcodeSymbology>(['code128', 'ean13', 'upca', 'code39', 'itf14']);
const BC_ALIGN = new Set(['left', 'center', 'right']);
const BC_POS = new Set(['bottom', 'top']);

const clampNum = (v: unknown, min: number, max: number): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : undefined;
const asBool = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
const asHex = (v: unknown): string | undefined => (typeof v === 'string' && HEX_COLOR_RE.test(v.trim()) ? v.trim() : undefined);

function sanitizeQrMeta(raw: Record<string, unknown>): Partial<QrRenderParams> {
  const out: Partial<QrRenderParams> = {};
  if (typeof raw.data === 'string' && raw.data.length > 0 && raw.data.length <= 4296) out.data = raw.data;
  if (typeof raw.ecc === 'string' && QR_ECCS.has(raw.ecc)) out.ecc = raw.ecc as QrRenderParams['ecc'];
  if (typeof raw.moduleStyle === 'string' && QR_MODULES.has(raw.moduleStyle)) out.moduleStyle = raw.moduleStyle as QrRenderParams['moduleStyle'];
  if (typeof raw.cornerStyle === 'string' && QR_CORNERS.has(raw.cornerStyle)) out.cornerStyle = raw.cornerStyle as QrRenderParams['cornerStyle'];
  const size = clampNum(raw.size, 64, 4096); if (size !== undefined) out.size = size;
  const qz = clampNum(raw.quietZone, 0, 16); if (qz !== undefined) out.quietZone = Math.round(qz);
  const rd = clampNum(raw.roundness, 0, 1); if (rd !== undefined) out.roundness = rd;
  const pr = clampNum(raw.plateRadius, 0, 128); if (pr !== undefined) out.plateRadius = pr;
  const ls = clampNum(raw.logoScale, 0.1, 0.3); if (ls !== undefined) out.logoScale = ls;
  const fg = asHex(raw.fgColor); if (fg) out.fgColor = fg;
  const bg = asHex(raw.bgColor); if (bg) out.bgColor = bg;
  const sb = asBool(raw.showBackground); if (sb !== undefined) out.showBackground = sb;
  const inv = asBool(raw.invertColors); if (inv !== undefined) out.invertColors = inv;
  const hide = asBool(raw.hideDotsBehindLogo); if (hide !== undefined) out.hideDotsBehindLogo = hide;
  if (typeof raw.logoDataUrl === 'string' && isSafeLogoDataUrl(raw.logoDataUrl)) out.logoDataUrl = raw.logoDataUrl.trim();
  return out;
}

function sanitizeBarcodeMeta(raw: Record<string, unknown>): Partial<BarcodeRenderParams> {
  const out: Partial<BarcodeRenderParams> = {};
  if (typeof raw.symbology === 'string' && BC_SYMS.has(raw.symbology as BarcodeSymbology)) out.symbology = raw.symbology as BarcodeSymbology;
  if (typeof raw.data === 'string' && raw.data.length > 0 && raw.data.length <= 256) out.data = raw.data;
  const width = clampNum(raw.width, 80, 4096); if (width !== undefined) out.width = width;
  const bh = clampNum(raw.barHeight, 16, 1024); if (bh !== undefined) out.barHeight = bh;
  const qz = clampNum(raw.quietZone, 0, 32); if (qz !== undefined) out.quietZone = Math.round(qz);
  const br = clampNum(raw.barRoundness, 0, 1); if (br !== undefined) out.barRoundness = br;
  const bwr = clampNum(raw.barWidthRatio, 0.7, 1.05); if (bwr !== undefined) out.barWidthRatio = bwr;
  const pr = clampNum(raw.plateRadius, 0, 48); if (pr !== undefined) out.plateRadius = pr;
  const py = clampNum(raw.padY, 0, 96); if (py !== undefined) out.padY = py;
  const ts = clampNum(raw.textSize, 8, 48); if (ts !== undefined) out.textSize = ts;
  const tg = clampNum(raw.textGap, 2, 48); if (tg !== undefined) out.textGap = tg;
  const fg = asHex(raw.fgColor); if (fg) out.fgColor = fg;
  const bg = asHex(raw.bgColor); if (bg) out.bgColor = bg;
  const sb = asBool(raw.showBackground); if (sb !== undefined) out.showBackground = sb;
  const inv = asBool(raw.invertColors); if (inv !== undefined) out.invertColors = inv;
  const st = asBool(raw.showText); if (st !== undefined) out.showText = st;
  if (typeof raw.textAlign === 'string' && BC_ALIGN.has(raw.textAlign)) out.textAlign = raw.textAlign as BarcodeRenderParams['textAlign'];
  if (typeof raw.textPosition === 'string' && BC_POS.has(raw.textPosition)) out.textPosition = raw.textPosition as BarcodeRenderParams['textPosition'];
  return out;
}

/** Encodes a vector layer's parametric QR/barcode metadata for lossless SVG round-trip. */
export function encodeLayerCodeMeta(codeSpec: NonNullable<VectorLayer['codeSpec']>): string {
  const { logoDataUrl: _omitLogo, ...params } = codeSpec.params ?? {};
  void _omitLogo;
  return JSON.stringify({
    v: 1,
    mode: codeSpec.kind,
    ...(codeSpec.kind === 'qr' ? { qr: params } : { barcode: params }),
    ...(codeSpec.textLayerId ? { textLayerId: codeSpec.textLayerId } : {}),
  });
}

function readDomHexFill(el: Element | null | undefined): string | undefined {
  if (!el) return undefined;
  return asHex(el.getAttribute('fill'));
}

function buildDecodedMeta(
  rawAttr: string,
  rectFill: string | undefined,
  pathFill: string | undefined,
  rawLogoHref: string | undefined,
): DecodedLayerCodeMeta | null {
  try {
    const meta = JSON.parse(rawAttr) as {
      mode?: 'qr' | 'barcode';
      qr?: Record<string, unknown>;
      barcode?: Record<string, unknown>;
      textLayerId?: unknown;
    };
    const logoHref = isSafeLogoDataUrl(rawLogoHref) ? rawLogoHref.trim() : undefined;
    const textLayerId = typeof meta.textLayerId === 'string' && meta.textLayerId.length > 0 ? meta.textLayerId : undefined;

    if (meta.mode === 'qr' && meta.qr && typeof meta.qr === 'object') {
      const qr = sanitizeQrMeta(meta.qr);
      if (!qr.data) return null;
      const bgFill = qr.showBackground === false ? undefined : rectFill;
      const colors = qr.invertColors
        ? { ...(bgFill ? { fgColor: bgFill } : {}), ...(pathFill ? { bgColor: pathFill } : {}) }
        : { ...(pathFill ? { fgColor: pathFill } : {}), ...(bgFill ? { bgColor: bgFill } : {}) };
      const merged = { ...qr, ...colors, ...(logoHref ? { logoDataUrl: logoHref } : {}) };
      return {
        mode: 'qr',
        rawValue: qr.data,
        qrParams: merged,
        codeSpec: { kind: 'qr', params: { ...merged } },
      };
    }
    if (meta.mode === 'barcode' && meta.barcode && typeof meta.barcode === 'object') {
      const bc = sanitizeBarcodeMeta(meta.barcode);
      if (!bc.data || !bc.symbology) return null;
      const bgFill = bc.showBackground === false ? undefined : rectFill;
      const colors = bc.invertColors
        ? { ...(bgFill ? { fgColor: bgFill } : {}), ...(pathFill ? { bgColor: pathFill } : {}) }
        : { ...(pathFill ? { fgColor: pathFill } : {}), ...(bgFill ? { bgColor: bgFill } : {}) };
      const merged = { ...bc, ...colors };
      return {
        mode: 'barcode',
        symbology: bc.symbology,
        rawValue: bc.data,
        barcodeParams: merged,
        codeSpec: { kind: 'barcode', params: { ...merged }, ...(textLayerId ? { textLayerId } : {}) },
      };
    }
  } catch {
    return null;
  }
  return null;
}

/** Reads `data-ogs-code` from an SVG element (root `<svg>` or layer `<g>`) using the DOM, never regex. */
export function decodeCodeMetaElement(el: Element): DecodedLayerCodeMeta | null {
  const rawAttr = el.getAttribute('data-ogs-code');
  if (!rawAttr) return null;
  const rects = Array.from(el.getElementsByTagName('rect'));
  const bgRect = rects.find((r) => !r.hasAttribute('data-ogs-logo-bg') && r.getAttribute('data-ogs') !== 'text-deco');
  const rectFill = readDomHexFill(bgRect);
  const pathEl = el.getElementsByTagName('path')[0];
  const pathFill = readDomHexFill(pathEl);
  const imgEl = el.getElementsByTagName('image')[0];
  const rawLogoHref = imgEl?.getAttribute('href') ?? imgEl?.getAttribute('xlink:href') ?? undefined;
  return buildDecodedMeta(rawAttr, rectFill, pathFill, rawLogoHref);
}

function unescapeXmlAttr(v: string): string {
  return v
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function readTagAttr(tagMarkup: string, attrName: string): string | undefined {
  const re = new RegExp(`\\b${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const m = re.exec(tagMarkup);
  return m ? unescapeXmlAttr(m[1] ?? m[2] ?? '') : undefined;
}

/** Parses an SVG string via DOMParser (with pure-Node fallback when DOMParser is absent) and decodes `data-ogs-code`. */
export function decodeOgsSvgCodeDom(svgText: string): DecodedLayerCodeMeta | null {
  if (!svgText.includes('data-ogs-code')) return null;
  if (typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
      const root = doc.documentElement;
      if (!root || doc.getElementsByTagName('parsererror').length) return null;
      const direct = decodeCodeMetaElement(root);
      if (direct) return direct;
      const tagged = root.querySelector('[data-ogs-code]');
      return tagged ? decodeCodeMetaElement(tagged) : null;
    } catch {
      return null;
    }
  }
  // Pure-Node fallback (CLI / non-jsdom tests)
  const rawAttr = readTagAttr(svgText, 'data-ogs-code');
  if (!rawAttr) return null;
  const rectTags = [...svgText.matchAll(/<rect\b[^>]*>/gi)].map((m) => m[0]);
  const bgRect = rectTags.find((t) => !/\bdata-ogs-logo-bg\s*=/i.test(t) && readTagAttr(t, 'data-ogs') !== 'text-deco');
  const rectFill = asHex(bgRect ? readTagAttr(bgRect, 'fill') : undefined);
  const pathTag = /<path\b[^>]*>/i.exec(svgText)?.[0];
  const pathFill = asHex(pathTag ? readTagAttr(pathTag, 'fill') : undefined);
  const imgTag = /<image\b[^>]*>/i.exec(svgText)?.[0];
  const rawLogoHref = imgTag ? (readTagAttr(imgTag, 'href') ?? readTagAttr(imgTag, 'xlink:href')) : undefined;
  return buildDecodedMeta(rawAttr, rectFill, pathFill, rawLogoHref);
}
