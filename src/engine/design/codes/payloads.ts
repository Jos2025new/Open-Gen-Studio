/**
 * Guided payload builders for novices & pros:
 * Raw text, URL, Wi-Fi, vCard 3.0, Email, and GS1 Digital Link (Sunrise 2027).
 */

export type QrPayloadKind = 'raw' | 'url' | 'wifi' | 'vcard' | 'email' | 'gs1';

export interface QrPayloadFields {
  raw: string;
  url: string;
  wifiSsid: string;
  wifiPassword: string;
  wifiAuth: 'WPA' | 'WEP' | 'nopass';
  wifiHidden: boolean;
  vcardName: string;
  vcardOrg: string;
  vcardPhone: string;
  vcardEmail: string;
  vcardUrl: string;
  emailTo: string;
  emailSubject: string;
  emailBody: string;
  gs1Domain: string;
  gs1Gtin: string;
  gs1Lot: string;
  gs1Expiry: string; // YYMMDD
  gs1Serial: string;
}

export const DEFAULT_QR_PAYLOAD_FIELDS: QrPayloadFields = {
  raw: 'https://opengeneration.studio',
  url: 'https://opengeneration.studio',
  wifiSsid: 'Studio-WiFi',
  wifiPassword: '',
  wifiAuth: 'WPA',
  wifiHidden: false,
  vcardName: 'Alex Rivera',
  vcardOrg: 'Open Gen Studio',
  vcardPhone: '+1-555-0100',
  vcardEmail: 'hello@example.com',
  vcardUrl: '',
  emailTo: 'hello@example.com',
  emailSubject: 'Hello',
  emailBody: '',
  gs1Domain: 'https://id.gs1.org',
  gs1Gtin: '09506000134352',
  gs1Lot: 'LOT26A',
  gs1Expiry: '271231',
  gs1Serial: 'SN0001',
};

function escapeWifi(s: string): string {
  return s.replace(/([\\;,:"])/g, '\\$1');
}

function escapeVcard(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function buildQrPayload(kind: QrPayloadKind, f: QrPayloadFields): string {
  switch (kind) {
    case 'raw':
      return f.raw;
    case 'url': {
      const trimmed = f.url.trim();
      if (!trimmed) return '';
      return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    }
    case 'wifi':
      return `WIFI:T:${f.wifiAuth};S:${escapeWifi(f.wifiSsid)};P:${f.wifiAuth === 'nopass' ? '' : escapeWifi(f.wifiPassword)};${f.wifiHidden ? 'H:true;' : ''};`;
    case 'vcard': {
      const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
      const fn = f.vcardName.trim();
      if (fn) {
        const parts = fn.split(/\s+/);
        const last = parts.length > 1 ? parts.pop()! : '';
        lines.push(`N:${escapeVcard(last)};${escapeVcard(parts.join(' '))};;;`);
        lines.push(`FN:${escapeVcard(fn)}`);
      }
      if (f.vcardOrg.trim()) lines.push(`ORG:${escapeVcard(f.vcardOrg.trim())}`);
      if (f.vcardPhone.trim()) lines.push(`TEL:${escapeVcard(f.vcardPhone.trim())}`);
      if (f.vcardEmail.trim()) lines.push(`EMAIL:${escapeVcard(f.vcardEmail.trim())}`);
      if (f.vcardUrl.trim()) lines.push(`URL:${escapeVcard(f.vcardUrl.trim())}`);
      lines.push('END:VCARD');
      return lines.join('\r\n');
    }
    case 'email': {
      const pairs: string[] = [];
      if (f.emailSubject.trim()) pairs.push(`subject=${encodeURIComponent(f.emailSubject.trim())}`);
      if (f.emailBody.trim()) pairs.push(`body=${encodeURIComponent(f.emailBody.trim())}`);
      return `mailto:${f.emailTo.trim()}${pairs.length ? `?${pairs.join('&')}` : ''}`;
    }
    case 'gs1': {
      const base = (f.gs1Domain.trim() || 'https://id.gs1.org').replace(/\/+$/, '');
      const digits = f.gs1Gtin.replace(/\D/g, '');
      const gtin = digits.length >= 14 ? digits.slice(-14) : digits.padStart(14, '0');
      let uri = `${base}/01/${gtin}`;
      if (f.gs1Lot.trim()) uri += `/10/${encodeURIComponent(f.gs1Lot.trim())}`;
      if (f.gs1Serial.trim()) uri += `/21/${encodeURIComponent(f.gs1Serial.trim())}`;
      const query = new URLSearchParams();
      if (/^\d{6}$/.test(f.gs1Expiry.trim())) query.set('17', f.gs1Expiry.trim());
      const qs = query.toString();
      return qs ? `${uri}?${qs}` : uri;
    }
  }
}

export const QR_PAYLOAD_KINDS: ReadonlyArray<{ id: QrPayloadKind; label: string }> = [
  { id: 'url', label: 'URL' },
  { id: 'raw', label: 'Text' },
  { id: 'wifi', label: 'Wi-Fi' },
  { id: 'vcard', label: 'vCard' },
  { id: 'email', label: 'Email' },
  { id: 'gs1', label: 'GS1 Link' },
];

function safeDecodeURIComponent(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Auto-classifies a decoded QR string into the right novice/pro template + fields. */
export function parseQrPayloadToFields(raw: string): { kind: QrPayloadKind; fields: Partial<QrPayloadFields> } {
  const s = raw.trim();
  if (/^WIFI:/i.test(s)) {
    const body = s.slice(5);
    const get = (tag: string) => {
      const m = body.match(new RegExp(`(?:^|;)${tag}:((?:\\\\.|[^;])*)`, 'i'));
      return m ? m[1].replace(/\\([\\;,:"])/g, '$1') : '';
    };
    const authRaw = get('T').toUpperCase();
    const wifiAuth: QrPayloadFields['wifiAuth'] = authRaw === 'WEP' ? 'WEP' : authRaw === 'NOPASS' ? 'nopass' : 'WPA';
    return {
      kind: 'wifi',
      fields: {
        wifiSsid: get('S'),
        wifiPassword: get('P'),
        wifiAuth,
        wifiHidden: /^true$/i.test(get('H')),
      },
    };
  }
  if (/^BEGIN:VCARD/i.test(s)) {
    const line = (k: string) => {
      const m = s.match(new RegExp(`^${k}(?:;[^:]*)?:(.*)$`, 'im'));
      return m ? m[1].trim().replace(/\\([\\;,n])/g, (_, c) => (c === 'n' ? '\n' : c)) : '';
    };
    return {
      kind: 'vcard',
      fields: {
        vcardName: line('FN'),
        vcardOrg: line('ORG'),
        vcardPhone: line('TEL'),
        vcardEmail: line('EMAIL'),
        vcardUrl: line('URL'),
      },
    };
  }
  if (/^mailto:/i.test(s)) {
    const [addrPart, queryPart = ''] = s.slice(7).split('?');
    const params = new URLSearchParams(queryPart);
    return {
      kind: 'email',
      fields: {
        emailTo: safeDecodeURIComponent(addrPart),
        emailSubject: params.get('subject') ?? '',
        emailBody: params.get('body') ?? '',
      },
    };
  }
  const gs1Match = s.match(/^(https?:\/\/[^/]+)\/01\/(\d{14})(?:\/10\/([^/?]+))?(?:\/21\/([^/?]+))?(?:\?(.*))?$/i);
  if (gs1Match) {
    const qs = new URLSearchParams(gs1Match[5] ?? '');
    return {
      kind: 'gs1',
      fields: {
        gs1Domain: gs1Match[1],
        gs1Gtin: gs1Match[2],
        gs1Lot: gs1Match[3] ? safeDecodeURIComponent(gs1Match[3]) : '',
        gs1Serial: gs1Match[4] ? safeDecodeURIComponent(gs1Match[4]) : '',
        gs1Expiry: qs.get('17') ?? '',
      },
    };
  }
  if (/^https?:\/\//i.test(s)) {
    return { kind: 'url', fields: { url: s } };
  }
  return { kind: 'raw', fields: { raw } };
}
