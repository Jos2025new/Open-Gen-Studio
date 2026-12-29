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
  vcardUrl: 'https://opengeneration.studio',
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
      if (f.vcardName.trim()) lines.push(`FN:${f.vcardName.trim()}`);
      if (f.vcardOrg.trim()) lines.push(`ORG:${f.vcardOrg.trim()}`);
      if (f.vcardPhone.trim()) lines.push(`TEL:${f.vcardPhone.trim()}`);
      if (f.vcardEmail.trim()) lines.push(`EMAIL:${f.vcardEmail.trim()}`);
      if (f.vcardUrl.trim()) lines.push(`URL:${f.vcardUrl.trim()}`);
      lines.push('END:VCARD');
      return lines.join('\n');
    }
    case 'email': {
      const params = new URLSearchParams();
      if (f.emailSubject.trim()) params.set('subject', f.emailSubject.trim());
      if (f.emailBody.trim()) params.set('body', f.emailBody.trim());
      const q = params.toString();
      return `mailto:${f.emailTo.trim()}${q ? `?${q}` : ''}`;
    }
    case 'gs1': {
      const base = (f.gs1Domain.trim() || 'https://id.gs1.org').replace(/\/+$/, '');
      const gtin = f.gs1Gtin.replace(/\D/g, '').padStart(14, '0').slice(0, 14);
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
