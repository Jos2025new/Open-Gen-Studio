import type { DesignDoc } from '../../engine/types';
import { prepareDesignExport } from '../../engine/design/exportDesign';
import type { ExportTarget } from '../../engine/design/exportJob';
import {
  DEFAULT_EXPORT,
  pdfPage,
  type ExportFormat,
  type ExportSettings,
  type RememberedExport,
} from '../../engine/design/exportSettings';

export const EXT_TO_FORMAT: Record<string, ExportFormat> = {
  png: 'png',
  jpg: 'jpg',
  jpeg: 'jpg',
  webp: 'webp',
  svg: 'svg',
  pdf: 'pdf',
  tif: 'tiff16',
  tiff: 'tiff16',
  exr: 'exr-half',
  avif: 'avif-lossless',
};

const stable = (value: unknown): string =>
  JSON.stringify(value, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
        Object.entries(v)
          .filter(([, x]) => x !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1)),
      )
      : v,
  );

export function initialExport(doc: DesignDoc): RememberedExport {
  const saved = doc.lastExport ?? { settings: DEFAULT_EXPORT };
  return saved.settings.pdf === 'a4'
    ? { ...saved, settings: { ...saved.settings, pdf: pdfPage('a4') } }
    : saved;
}

export const sameSettings = (a: ExportSettings, b: ExportSettings) => {
  const strip = ({ preset: _p, base: _b, fitInstagram: _f, ...rest }: ExportSettings) => rest;
  return (
    stable(strip(initialExport({ lastExport: { settings: a } } as DesignDoc).settings))
    === stable(strip(initialExport({ lastExport: { settings: b } } as DesignDoc).settings))
  );
};

/** Export each selected page via `prepareDesignExport` so Simple All-pages keeps custom filename, quality, background override and fitInstagram. */
export async function prepareSimplePagesExport(args: {
  doc: DesignDoc;
  pages: readonly { id: string; name: string }[];
  activePageId: string;
  validIds: readonly string[];
  settings: ExportSettings;
  target: ExportTarget;
  baseName: string;
  signal: AbortSignal;
  onProgress: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const files = [];
  for (let i = 0; i < args.validIds.length; i++) {
    args.signal.throwIfAborted();
    const pgId = args.validIds[i];
    const pg = args.pages.find((p) => p.id === pgId) ?? { id: args.activePageId, name: 'Page' };
    args.onProgress(`Preparing page ${i + 1} of ${args.validIds.length}…`);
    const pageDocForExport = pg.id === args.activePageId ? args.doc : { ...args.doc, activePageId: pg.id };
    const res = await prepareDesignExport(
      pageDocForExport,
      args.settings,
      args.target,
      args.signal,
      undefined,
      `${args.baseName}-${pg.name.replace(/\s+/g, '-')}`,
    );
    for (const n of res.notices) args.onNotice(n);
    files.push(...res.files);
  }
  return files;
}
