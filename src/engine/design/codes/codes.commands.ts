import { z } from 'zod';
import { docCommand, hasTarget } from '../commandKit';
import { DEFAULT_BARCODE_PARAMS, DEFAULT_QR_PARAMS, insertBarcodeToDoc, insertQrToDoc } from './codeRender';

export const commands = [
  docCommand({
    id: 'designer.code.insert_qr',
    title: 'Insert parametric QR code',
    description: 'Generates an ISO/IEC 18004 vector QR code layer centered on the active page (supports ECC L/M/Q/H, module/corner styles, quiet zone, and colors). Returns {layerId, version, size}.',
    args: z.object({
      data: z.string().min(1).max(2048),
      ecc: z.enum(['L', 'M', 'Q', 'H']).optional(),
      size: z.number().min(64).max(2048).optional(),
      quietZone: z.number().int().min(0).max(12).optional(),
      moduleStyle: z.enum(['square', 'rounded', 'dots', 'diamond']).optional(),
      cornerStyle: z.enum(['square', 'rounded', 'dot']).optional(),
      roundness: z.number().min(0).max(1).optional(),
      fgColor: z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).optional(),
      bgColor: z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).optional(),
      showBackground: z.boolean().optional(),
      invertColors: z.boolean().optional(),
    }).strict(),
    effect: 'write',
    available: (ctx) => hasTarget(ctx),
    run: (on, args) => insertQrToDoc(on.session, on.doc, { ...DEFAULT_QR_PARAMS, ...args }),
  }),
  docCommand({
    id: 'designer.code.insert_barcode',
    title: 'Insert parametric barcode',
    description: 'Generates an ISO/GS1 1D vector barcode layer (Code 128, EAN-13, UPC-A, Code 39, ITF-14) centered on the active page with optional human-readable text. Returns {layerId, textLayerId?, displayText}.',
    args: z.object({
      symbology: z.enum(['code128', 'ean13', 'upca', 'code39', 'itf14']),
      data: z.string().min(1).max(128),
      width: z.number().min(120).max(2048).optional(),
      barHeight: z.number().min(24).max(600).optional(),
      quietZone: z.number().int().min(0).max(24).optional(),
      fgColor: z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).optional(),
      bgColor: z.string().regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/).optional(),
      showBackground: z.boolean().optional(),
      invertColors: z.boolean().optional(),
      showText: z.boolean().optional(),
      barRoundness: z.number().min(0).max(1).optional(),
    }).strict(),
    effect: 'write',
    available: (ctx) => hasTarget(ctx),
    run: (on, args) => insertBarcodeToDoc(on.session, on.doc, { ...DEFAULT_BARCODE_PARAMS, ...args }),
  }),
];
