import { zlibSync } from 'fflate';

/* Low-level PDF 1.6 (ISO 15930-7 PDF/X-4) binary object & stream serializer (T7). */

const enc = new TextEncoder();

export function pdfEscape(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
    .replace(/[\x00-\x1f\x7f]/g, '');
}

/** Encode a PDF text string: ASCII literal `(...)` or UTF-16BE hex `<FEFF...>` for full Unicode (accents, ñ, emoji). */
export function pdfTextString(raw: string): string {
  const clean = raw.replace(/[\r\n]+/g, ' ').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
  if (/^[\x20-\x7e]*$/.test(clean)) return `(${pdfEscape(clean)})`;
  let hex = 'FEFF';
  for (let i = 0; i < clean.length; i++) {
    hex += clean.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  }
  return `<${hex}>`;
}

export function pdfNum(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const r = Math.round(v * 10000) / 10000;
  return Object.is(r, -0) ? '0' : String(r);
}

export class PdfWriter {
  private readonly objects: Array<Uint8Array | null> = [null]; // 1-based object IDs
  private readonly iccByKey = new Map<string, number>();

  alloc(): number {
    this.objects.push(null);
    return this.objects.length - 1;
  }

  setObj(id: number, body: string | Uint8Array): void {
    this.objects[id] = typeof body === 'string' ? enc.encode(body) : body;
  }

  addObj(body: string | Uint8Array): number {
    const id = this.alloc();
    this.setObj(id, body);
    return id;
  }

  addStream(dictEntries: Record<string, string>, rawBytes: Uint8Array, compress = true): number {
    const data = compress ? zlibSync(rawBytes) : rawBytes;
    const entries = {
      ...dictEntries,
      Length: String(data.byteLength),
      ...(compress ? { Filter: '/FlateDecode' } : {}),
    };
    const dict = `<< ${Object.entries(entries).map(([k, v]) => `/${k} ${v}`).join(' ')} >>\nstream\n`;
    const head = enc.encode(dict);
    const tail = enc.encode('\nendstream');
    const out = new Uint8Array(head.byteLength + data.byteLength + tail.byteLength);
    out.set(head, 0);
    out.set(data, head.byteLength);
    out.set(tail, head.byteLength + data.byteLength);
    return this.addObj(out);
  }

  /** Deduplicated compressed ICC profile stream (`/N 3` for RGB, `/N 4` for CMYK). */
  addIccProfile(key: string, iccBytes: Uint8Array, components: 3 | 4): number {
    const existing = this.iccByKey.get(key);
    if (existing !== undefined) return existing;
    const alt = components === 4 ? '/DeviceCMYK' : '/DeviceRGB';
    const id = this.addStream({ N: String(components), Alternate: alt }, iccBytes, true);
    this.iccByKey.set(key, id);
    return id;
  }

  /** Uncompressed XMP metadata packet declaring ISO 15930-7 PDF/X-4 conformance. */
  addXmpMetadata(title: string, isoDate: string, meta?: { author?: string; subject?: string; language?: string }): number {
    const escXml = (s: string) => s
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
      .replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]!));
    const safeTitle = escXml(title);
    const rawLang = meta?.language?.trim() ?? '';
    const lang = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/.test(rawLang) ? rawLang : '';
    const altItems = (val: string) => (
      lang
        ? `<rdf:li xml:lang="x-default">${val}</rdf:li><rdf:li xml:lang="${lang}">${val}</rdf:li>`
        : `<rdf:li xml:lang="x-default">${val}</rdf:li>`
    );
    const extra: string[] = [];
    if (meta?.author?.trim()) {
      extra.push(`      <dc:creator><rdf:Seq><rdf:li>${escXml(meta.author.trim())}</rdf:li></rdf:Seq></dc:creator>`);
    }
    if (meta?.subject?.trim()) {
      extra.push(`      <dc:description><rdf:Alt>${altItems(escXml(meta.subject.trim()))}</rdf:Alt></dc:description>`);
    }
    if (lang) {
      extra.push(`      <dc:language><rdf:Bag><rdf:li>${lang}</rdf:li></rdf:Bag></dc:language>`);
    }
    const xml = [
      '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
      '<x:xmpmeta xmlns:x="adobe:ns:meta/">',
      '  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">',
      '    <rdf:Description rdf:about=""',
      '      xmlns:dc="http://purl.org/dc/elements/1.1/"',
      '      xmlns:xmp="http://ns.adobe.com/xap/1.0/"',
      '      xmlns:pdf="http://ns.adobe.com/pdf/1.3/"',
      '      xmlns:pdfxid="http://www.npes.org/pdfx/ns/id/">',
      `      <dc:title><rdf:Alt>${altItems(safeTitle)}</rdf:Alt></dc:title>`,
      ...extra,
      `      <xmp:CreateDate>${isoDate}</xmp:CreateDate>`,
      `      <xmp:ModifyDate>${isoDate}</xmp:ModifyDate>`,
      '      <xmp:CreatorTool>Open Gen Studio</xmp:CreatorTool>',
      '      <pdf:Trapped>False</pdf:Trapped>',
      '      <pdfxid:GTS_PDFXVersion>PDF/X-4</pdfxid:GTS_PDFXVersion>',
      '    </rdf:Description>',
      '  </rdf:RDF>',
      '</x:xmpmeta>',
      '<?xpacket end="w"?>',
    ].join('\n');
    return this.addStream({ Type: '/Metadata', Subtype: '/XML' }, enc.encode(xml), false);
  }

  /** Serializes the complete PDF 1.6 file with binary header, xref table and trailer /ID. */
  finish(catalogId: number, infoId: number, idHex: string): Uint8Array {
    const chunks: Uint8Array[] = [];
    let offset = 0;
    const push = (bytes: Uint8Array) => { chunks.push(bytes); offset += bytes.byteLength; };

    // PDF 1.6 header + 4 high-bit binary bytes as required by ISO 32000-1 / PDF/X-4.
    push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x36, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    const offsets: number[] = [0];
    for (let id = 1; id < this.objects.length; id++) {
      offsets[id] = offset;
      push(enc.encode(`${id} 0 obj\n`));
      push(this.objects[id] ?? enc.encode('null'));
      push(enc.encode('\nendobj\n'));
    }

    const xrefOffset = offset;
    const lines = [`xref`, `0 ${this.objects.length}`, `0000000000 65535 f `];
    for (let id = 1; id < this.objects.length; id++) {
      lines.push(`${String(offsets[id]).padStart(10, '0')} 00000 n `);
    }
    const hex32 = idHex.replace(/[^0-9a-f]/gi, '').slice(0, 32).padEnd(32, '0');
    lines.push(
      'trailer',
      `<< /Size ${this.objects.length} /Root ${catalogId} 0 R /Info ${infoId} 0 R /ID [<${hex32}> <${hex32}>] >>`,
      'startxref',
      String(xrefOffset),
      '%%EOF\n',
    );
    push(enc.encode(lines.join('\n')));

    const total = new Uint8Array(offset);
    let pos = 0;
    for (const c of chunks) { total.set(c, pos); pos += c.byteLength; }
    return total;
  }
}
