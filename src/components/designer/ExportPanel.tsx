import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { uid } from '../../lib/id';
import type { DesignDoc } from '../../engine/types';
import {
  currentExportTarget,
  deliverDesignExport,
  prepareDesignExport,
  prepareDesignPreview,
  rememberDesignExport,
  resolveExportTarget,
} from '../../engine/design/exportDesign';
import {
  exportDownloadFile,
  exportFileNames,
  exportGeometry,
  validateExport,
  type ExportTarget,
} from '../../engine/design/exportJob';
import { canChooseFolder, chooseFolder, writeFilesToFolder, type FolderHandle } from '../../engine/design/exportFolder';
import { useObjectSelection } from '../../engine/design/objectSelection';
import {
  BUILTIN_EXPORTS,
  DEFAULT_EXPORT,
  exportExtension,
  exportRows,
  isHighPrecisionRasterFormat,
  isProfessionalFormat,
  pageLayout,
  PDF_PAPERS,
  pdfPage,
  type ExportFormat,
  type ExportSettings,
  type RememberedExport,
} from '../../engine/design/exportSettings';
import { getSelection, useSelectionVersion } from '../../engine/design/pixelSelection';
import { rasterVersion, subscribeRaster } from '../../engine/design/raster';
import { setSettings, useStore } from '../../store/store';
import {
  blankNotice,
  emptyPageNotice,
  hasVisibleContent,
  hasVisibleContentInBox,
  isNearUniform,
  parseColor,
  samplePreview,
} from '../../engine/design/exportContrast';
import { activePageOf, hasMultiplePages, pagesOf } from '../../engine/design/pages';
import { buildObjectsExportDoc, exportAllPages, exportSinglePage } from '../../engine/design/pagesExport';
import { exportError } from '../../engine/design/exportErrors';
import { X } from '../ui/icons';
import { Button, IconButton } from '../ui/primitives';
import { ExportAdvanceTab, type ExportPageScope } from './ExportAdvanceTab';
import { ExportSimpleTab } from './ExportSimpleTab';
import './NewDocumentDialog.css';
import './ExportPanel.css';

type ExportMode = 'simple' | 'advance';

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

const sameSettings = (a: ExportSettings, b: ExportSettings) => {
  const strip = ({ preset: _p, base: _b, fitInstagram: _f, ...rest }: ExportSettings) => rest;
  return (
    stable(strip(initialExport({ lastExport: { settings: a } } as DesignDoc).settings))
    === stable(strip(initialExport({ lastExport: { settings: b } } as DesignDoc).settings))
  );
};

const cm = (mm: number) => (Math.round((mm / 10) * 10) / 10).toFixed(1);
const EXT_TO_FORMAT: Record<string, ExportFormat> = {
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

const noPresets = [] as const;
const message = (error: unknown) =>
  exportError(error, 'The export could not be prepared, so try a smaller size or another format.').message;

function initialExport(doc: DesignDoc): RememberedExport {
  const saved = doc.lastExport ?? { settings: DEFAULT_EXPORT };
  return saved.settings.pdf === 'a4'
    ? { ...saved, settings: { ...saved.settings, pdf: pdfPage('a4') } }
    : saved;
}

function computeExportGeometry(doc: DesignDoc, settings: ExportSettings, target: ExportTarget) {
  validateExport(doc, settings, target);
  const first = exportRows(settings)[0];
  return exportGeometry(
    doc,
    { ...settings, size: settings.outputs?.length ? first.scale : settings.size, format: first.format },
    target,
  );
}

export function ExportPanel({
  sessionId,
  doc,
  onBack,
  onClose,
}: {
  sessionId: string;
  doc: DesignDoc;
  onBack?: () => void;
  onClose?: () => void;
}) {
  const [mode, setMode] = useState<ExportMode>('simple');
  const [draft, setDraft] = useState(() => initialExport(doc));
  const [choice, setChoice] = useState(() => draft.settings.preset ?? draft.settings.base ?? '');
  const [filename, setFilename] = useState(doc.name);
  const [progress, setProgress] = useState<string>();
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [preview, setPreview] = useState<{
    request: object;
    image?: HTMLCanvasElement;
    error?: string;
    blank?: boolean;
    emptyPage?: boolean;
  }>();
  const running = useRef<AbortController | null>(null);
  const [delivery, setDelivery] = useState<{ request: object; kb: number; notices: string[] }>();
  const [folder, setFolder] = useState<FolderHandle>();
  const [pageScope, setPageScope] = useState<ExportPageScope>('active-export');
  const [selectedPageId, setSelectedPageId] = useState(() => activePageOf(doc).id);
  const [selectedPageIds, setSelectedPageIds] = useState<string[]>(() => pagesOf(doc).map((pg) => pg.id));

  const custom = useStore((s) => s.settings.designExportPresets) ?? noPresets;
  const selectionVersion = useSelectionVersion();
  const objectPicks = useObjectSelection((st) => st.byDoc[doc.id]);
  const pixelVersion = useSyncExternalStore(subscribeRaster, rasterVersion);
  const { settings } = draft;
  const pages = pagesOf(doc);
  const multiPage = pages.length > 1;
  const activePage = activePageOf(doc);
  const currentSelectedPageId = pages.some((pg) => pg.id === selectedPageId) ? selectedPageId : activePage.id;
  const chosenPage = pageScope === 'single' ? (pages.find((pg) => pg.id === currentSelectedPageId) ?? activePage) : activePage;
  const activeBg = chosenPage.background;
  const rows = exportRows(settings);
  const pageColor =
    settings.background !== undefined
      ? settings.background
      : activeBg ?? (rows.some((r) => r.format === 'pdf' || r.format === 'jpg') ? '#ffffff' : null);

  const isPdfx = settings.format === 'pdfx4';
  const wholeBuilt = useMemo(() => {
    if (pageScope !== 'objects' || isPdfx) return undefined;
    if (!objectPicks?.length) return null;
    return buildObjectsExportDoc(doc, objectPicks, pageColor);
  }, [pageScope, isPdfx, doc, objectPicks, pageColor]);

  const target = useMemo(() => resolveExportTarget(doc, draft), [doc.id, draft, selectionVersion, objectPicks]);
  const pageDoc = useMemo(
    () => (pageScope === 'single' && currentSelectedPageId !== activePage.id ? { ...doc, activePageId: currentSelectedPageId } : doc),
    [doc, pageScope, currentSelectedPageId, activePage.id],
  );
  const evalDoc = wholeBuilt ? wholeBuilt.doc : pageDoc;
  const evalSettings = useMemo(
    () => (wholeBuilt ? { ...settings, area: 'canvas' as const } : settings),
    [wholeBuilt, settings],
  );
  const evalTarget = wholeBuilt ? {} : target;

  // Keep the thumbnail when only export metadata changes.
  const request = useMemo(
    () => ({}),
    [doc.id, doc.name, doc.width, doc.height, doc.dpi, doc.background, doc.layers, doc.activePageId, doc.pages, doc.page1, settings, target, pixelVersion, pageScope, currentSelectedPageId, wholeBuilt],
  );
  const { geometry, invalid } = useMemo(() => {
    if (pageScope === 'objects' && !isPdfx && !wholeBuilt) {
      return {
        geometry: undefined,
        invalid: !objectPicks?.length ? 'Pick objects on the canvas first.' : 'No visible objects selected.',
      };
    }
    try {
      return {
        geometry: computeExportGeometry(evalDoc, evalSettings, evalTarget),
        invalid: undefined,
      };
    } catch (err) {
      return { geometry: undefined, invalid: message(err) };
    }
  }, [pageScope, settings.format, wholeBuilt, objectPicks, evalDoc, evalSettings, evalTarget]);

  const image = preview?.request === request ? preview.image : undefined;
  const [lastImage, setLastImage] = useState<HTMLCanvasElement>();
  useEffect(() => {
    if (image) setLastImage(image);
  }, [image]);
  const delivered = delivery?.request === request ? delivery : undefined;
  const previewError = preview?.request === request ? preview.error : undefined;

  useEffect(() => () => { running.current?.abort(); }, []);

  useEffect(() => {
    if (invalid) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const img = await prepareDesignPreview(evalDoc, evalSettings, evalTarget, controller.signal);
        const inBox = geometry ? hasVisibleContentInBox(evalDoc, geometry.box) : hasVisibleContent(evalDoc);
        const emptyPage = settings.area === 'canvas' && !inBox;
        const sample = inBox ? samplePreview(img) : null;
        if (!controller.signal.aborted) {
          setPreview({
            request,
            image: img,
            emptyPage,
            blank: !emptyPage && !!sample && isNearUniform(sample, parseColor(pageColor)),
          });
        }
      } catch (err) {
        if (!controller.signal.aborted) setPreview({ request, error: message(err) });
      }
    }, lastImage ? 150 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [request, invalid]);

  function applyPresetSettings(next: ExportSettings, name: string) {
    setChoice(name);
    const normalized = { ...(next.pdf === 'a4' ? { ...next, pdf: pdfPage('a4') } : next), base: name || undefined };
    setDraft({ settings: normalized, target: currentExportTarget(doc, normalized) });
    setPageScope('active-export');
    setError(undefined);
    setStatus(undefined);
  }

  function patch(options: Partial<ExportSettings>) {
    const next = { ...settings, ...options };
    if (options.format && options.format !== settings.format) {
      if (options.format === 'pdfx4') {
        Object.assign(next, { area: 'canvas', size: 1, outputs: undefined, background: undefined, fitInstagram: undefined });
        setPageScope('active-export');
      } else if (options.format === 'pdf') {
        if (pageScope === 'all') setPageScope('active-export');
      } else if (isHighPrecisionRasterFormat(options.format)) {
        next.outputs = undefined;
        if (options.format === 'tiff16' && next.tiffCompression === 'jpeg') {
          next.tiffCompression = 'lzw';
        }
      }
      next.preset = undefined;
      next.fitInstagram = undefined;
      const keepsAlpha = ['png', 'webp', 'svg', 'png16', 'tiff16', 'avif-lossless', 'exr-half', 'exr-float'].includes(options.format);
      if (!keepsAlpha) next.background = undefined;
    }
    let nextTarget = options.area ? currentExportTarget(doc, next) : draft.target;
    if (options.area === 'layer') {
      const validLayer = doc.layers.find((l) => l.id === nextTarget && l.visible && l.type !== 'fx');
      if (!validLayer) {
        nextTarget = doc.layers.find((l) => l.visible && l.type !== 'fx')?.id;
      }
    }
    setDraft({ settings: next, target: nextTarget });
    setError(undefined);
    setStatus(undefined);
  }

  async function run() {
    if (running.current || invalid) return;
    const controller = new AbortController();
    running.current = controller;
    setError(undefined);
    setStatus(undefined);
    setProgress('Preparing export…');
    try {
      const batchFmt = settings.format !== 'pdf' && settings.format !== 'pdfx4' ? settings.format : undefined;
      const baseName = filename.trim() || doc.name;
      const wholeSingleBatch = pageScope === 'objects' && !!batchFmt && !settings.outputs?.length && !(settings.preset === 'instagram' && settings.fitInstagram);
      if (!isPdfx && (pageScope === 'all' || (pageScope === 'single' && !!batchFmt && mode !== 'simple') || wholeSingleBatch)) {
        const batchFormat = batchFmt ?? 'png';
        const withBg = pageColor !== null;
        const scale = typeof settings.size === 'number' ? settings.size : (geometry?.scale ?? 1);
        const batchNotices = new Set<string>();
        const pageOpts = {
          withBackground: withBg,
          scale,
          format: batchFormat,
          dpi: settings.dpi ?? doc.dpi,
          renderMode: settings.renderMode,
          tiffCompression: settings.tiffCompression,
          tiffQuality: settings.tiffQuality,
          signal: controller.signal,
          onNotice: (m: string) => batchNotices.add(m),
        };
        let files;
        if (pageScope === 'all') {
          const validIds = pages.map((pg) => pg.id).filter((id) => selectedPageIds.includes(id));
          if (validIds.length === 0) throw new Error('Select at least one page to export.');
          if (validIds.length === pages.length) {
            files = await exportAllPages(doc, pageOpts);
          } else {
            files = [];
            for (const pgId of validIds) {
              controller.signal.throwIfAborted();
              files.push(await exportSinglePage(doc, pgId, pageOpts));
            }
          }
        } else if (pageScope === 'objects') {
          const built = wholeBuilt ?? (objectPicks?.length ? buildObjectsExportDoc(doc, objectPicks, pageColor) : null);
          if (!built) throw new Error(!objectPicks?.length ? 'Pick objects on the canvas first.' : 'No visible objects selected.');
          const objectScale = geometry?.scale ?? scale;
          const objectFileName = exportFileNames(settings, `${baseName}-objects`)[0];
          files = [await exportSinglePage(built.doc, undefined, { ...pageOpts, scale: objectScale, fileName: objectFileName })];
        } else {
          const targetId = pages.some((pg) => pg.id === selectedPageId) ? selectedPageId : activePage.id;
          files = [await exportSinglePage(doc, targetId, pageOpts)];
        }
        controller.signal.throwIfAborted();
        if (files.length > 1 && !folder) setProgress('Packing ZIP…');
        let kb: number;
        let said: string;
        if (folder) {
          setProgress('Saving files…');
          const names = await writeFilesToFolder(folder, files, !!settings.subfolders);
          controller.signal.throwIfAborted();
          kb = Math.max(1, Math.round(files.reduce((sum, f) => sum + f.bytes.size, 0) / 1024));
          said = `Saved ${names.length === 1 ? names[0] : `${names.length} files`} to ${folder.name}.`;
        } else if (files.length === 1) {
          kb = Math.max(1, Math.round(files[0].bytes.size / 1024));
          said = `Download requested for ${deliverDesignExport(files[0])}.`;
        } else {
          const packed = await exportDownloadFile(`${baseName}-pages`, files, controller.signal);
          controller.signal.throwIfAborted();
          kb = Math.max(1, Math.round(packed.bytes.size / 1024));
          said = `Download requested for ${deliverDesignExport(packed)} (${files.length} pages).`;
        }
        setDelivery({ request, kb, notices: [...batchNotices] });
        if (doc.lastExport !== draft) rememberDesignExport(sessionId, doc.id, draft);
        setStatus(said);
      } else {
        const exportBase = pageScope === 'objects' ? `${baseName}-objects` : filename;
        const result = await prepareDesignExport(
          evalDoc,
          evalSettings,
          evalTarget,
          controller.signal,
          (done, total) => setProgress(total === 1 ? 'Preparing file…' : `Preparing file ${done + 1} of ${total}…`),
          exportBase,
        );
        controller.signal.throwIfAborted();
        if (result.files.length > 1 && !folder) setProgress('Packing ZIP…');
        let kb: number;
        let said: string;
        if (folder) {
          setProgress('Saving files…');
          const names = await writeFilesToFolder(folder, result.files, !!settings.subfolders);
          controller.signal.throwIfAborted();
          kb = Math.max(1, Math.round(result.files.reduce((sum, f) => sum + f.bytes.size, 0) / 1024));
          said = `Saved ${names.length === 1 ? names[0] : `${names.length} files`} to ${folder.name}.`;
        } else {
          const file = await exportDownloadFile(exportBase, result.files, controller.signal);
          controller.signal.throwIfAborted();
          kb = Math.max(1, Math.round(file.bytes.size / 1024));
          said = `Download requested for ${deliverDesignExport(file)}.`;
        }
        setDelivery({ request, kb, notices: result.notices });
        if (doc.lastExport !== draft) rememberDesignExport(sessionId, doc.id, draft);
        setStatus(said);
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(message(err));
    } finally {
      if (!controller.signal.aborted) setProgress(undefined);
      if (running.current === controller) running.current = null;
    }
  }

  function cancelExport() {
    running.current?.abort();
    running.current = null;
    setProgress(undefined);
    setStatus('Export cancelled. No file was downloaded.');
  }

  function savePreset(name: string): string | undefined {
    if (invalid) return invalid;
    if (
      [...BUILTIN_EXPORTS, ...custom].some((p) => p.name.toLowerCase() === name.toLowerCase())
      || name.toLowerCase() === 'custom'
    ) {
      return 'Choose a different preset name.';
    }
    const id = uid('export-preset');
    setSettings((s) => ({ designExportPresets: [...(s.designExportPresets ?? []), { id, name, settings }] }));
    setChoice(id);
    return undefined;
  }

  const instagramFit =
    settings.preset === 'instagram'
    && !!geometry
    && !settings.fitInstagram
    && geometry.box.w * 5 !== geometry.box.h * 4;
  const professional = isProfessionalFormat(settings.format);
  const pdfxAll = settings.format === 'pdfx4' && multiPage && settings.pdfxPages === 'all';
  const paper = rows[0].format === 'pdf' ? pdfPage(settings.pdf) : undefined;
  const chosen = [...BUILTIN_EXPORTS, ...custom].find((p) => p.id === choice);
  const edited = !!chosen && !sameSettings(settings, chosen.settings);
  const own = custom.find((p) => p.id === choice);
  const layout = paper && geometry ? pageLayout(paper, geometry.width, geometry.height, settings.print, settings.fitMode) : undefined;
  const [short, long] = paper ? PDF_PAPERS[paper.paper].mm : [0, 0];
  const trimMm = paper ? (paper.orientation === 'portrait' ? [short, long] : [long, short]) : [0, 0];
  const paperName = paper ? `${PDF_PAPERS[paper.paper].label} ${paper.orientation}` : '';
  const info = pdfxAll
    ? `${pages.length} pages · native sizes`
    : !isPdfx && pageScope === 'all'
      ? `${pages.length} pages · ZIP`
      : paper
        ? `${paperName}${settings.print ? ' trim' : ''} · ${cm(trimMm[0])} × ${cm(trimMm[1])} cm${settings.print ? ` + ${settings.print.bleedMm} mm bleed` : ''}`
        : geometry
          ? `${multiPage && settings.area === 'canvas' ? `${chosenPage.name} · ` : ''}${geometry.width} × ${geometry.height} px${rows.length > 1 ? ` · ${rows.length} files` : ''}`
          : '';

  const hasText = doc.layers.some((l) => l.type === 'text' && l.visible);
  const files = exportFileNames(settings, !isPdfx && pageScope === 'objects' ? `${filename.trim() || doc.name}-objects` : filename);
  const batchFmt = settings.format !== 'pdf' && !isPdfx ? settings.format : 'png';
  const batchExt = exportExtension(batchFmt);
  const currentSelectedPage = pages.find((pg) => pg.id === currentSelectedPageId) ?? activePage;
  const validSelectedPageIds = pages.map((pg) => pg.id).filter((id) => selectedPageIds.includes(id));
  const namesLine = !isPdfx && pageScope === 'all'
    ? `${validSelectedPageIds.length} ${validSelectedPageIds.length === 1 ? 'page' : 'pages'} (.${batchExt})${validSelectedPageIds.length > 1 && !folder ? ' · ZIP' : ''}`
    : !isPdfx && pageScope === 'single'
      ? `${(filename.trim() || doc.name).replace(/\s+/g, '-')}-${currentSelectedPage.name.replace(/\s+/g, '-')}.${batchExt}`
      : `${files.slice(0, 3).join(', ')}${files.length > 3 ? ` +${files.length - 3}` : ''}${files.length > 1 && !folder ? ' · ZIP' : ''}`;

  const warnings = [
    ...(preview?.request === request && preview.emptyPage
      ? [emptyPageNotice(activePageOf(doc).name, hasMultiplePages(doc) && hasVisibleContent(doc))]
      : []),
    ...(preview?.request === request && preview.blank ? [blankNotice(pageColor)] : []),
    ...(delivered?.notices ?? []),
  ];

  function handleFilenameChange(raw: string) {
    const m = raw.match(/^(.*)\.([a-z0-9]{2,5})\s*$/i);
    if (m) {
      const nextFmt = EXT_TO_FORMAT[m[2].toLowerCase()];
      if (nextFmt) {
        setFilename(m[1]);
        setStatus(undefined);
        if (nextFmt !== settings.format || settings.outputs?.length) {
          patch({ format: nextFmt, outputs: undefined });
        }
        return;
      }
    }
    setFilename(raw);
    setStatus(undefined);
  }

  return (
    <div className={`export-panel ${mode === 'advance' ? 'is-advance' : ''}`}>
      <div className="new-doc-head">
        <div className="new-doc-mode-tabs" role="tablist" aria-label="Export mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'simple'}
            className={`new-doc-mode-tab ${mode === 'simple' ? 'is-active' : ''}`}
            onClick={() => setMode('simple')}
          >
            Simple
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'advance'}
            className={`new-doc-mode-tab ${mode === 'advance' ? 'is-active' : ''}`}
            onClick={() => setMode('advance')}
          >
            Advance
          </button>
        </div>
        {onClose ? (
          <IconButton icon={X} label="Close" size="sm" onClick={onClose} />
        ) : onBack ? (
          <Button size="sm" variant="ghost" onClick={onBack}>Back to File</Button>
        ) : null}
      </div>

      {mode === 'simple' ? (
        <ExportSimpleTab
          docName={doc.name}
          docWidth={chosenPage.width}
          docHeight={chosenPage.height}
          pages={pages}
          pageScope={pageScope}
          selectedPageId={chosenPage.id}
          onPickPage={(value) => {
            if (value === 'all') {
              setPageScope('all');
              setSelectedPageIds(pages.map((pg) => pg.id));
            } else {
              setSelectedPageId(value);
              setPageScope('single');
            }
            setError(undefined);
            setStatus(undefined);
          }}
          filename={filename}
          setFilename={handleFilenameChange}
          choice={choice}
          settings={settings}
          custom={custom}
          geometry={geometry}
          layout={layout}
          info={info}
          deliveredKb={delivered?.kb}
          previewImage={image ?? lastImage}
          previewStale={!image}
          pageColor={pageColor}
          professional={professional}
          instagramFit={instagramFit}
          warnings={warnings}
          invalid={invalid}
          error={error}
          previewError={previewError}
          progress={progress}
          status={status}
          onSelectPreset={(id, nextSettings) => applyPresetSettings(nextSettings, id)}
          onPatch={patch}
          onExport={() => void run()}
          onCancel={cancelExport}
        />
      ) : (
        <ExportAdvanceTab
          doc={doc}
          filename={filename}
          setFilename={handleFilenameChange}
          choice={choice}
          edited={edited}
          own={own}
          custom={custom}
          settings={settings}
          targetChanged={
            settings.area !== 'canvas'
            && settings.area !== 'content'
            && draft.target !== currentExportTarget(doc, settings)
          }
          picked={!!objectPicks?.length}
          pixels={!!getSelection(doc.id)}
          geometry={geometry}
          paper={paper}
          layout={layout}
          pageColor={pageColor}
          professional={professional}
          hasText={hasText}
          instagramFit={instagramFit}
          info={info}
          deliveredKb={delivered?.kb}
          previewImage={image ?? lastImage}
          previewStale={!image}
          warnings={warnings}
          namesLine={namesLine}
          canChooseDest={canChooseFolder()}
          folder={folder}
          pageScope={pageScope}
          setPageScope={setPageScope}
          selectedPageId={currentSelectedPageId}
          setSelectedPageId={setSelectedPageId}
          selectedPageIds={validSelectedPageIds}
          setSelectedPageIds={setSelectedPageIds}
          targetLayerId={draft.target}
          onSelectLayer={(layerId) => {
            setDraft({ settings, target: layerId });
            setError(undefined);
            setStatus(undefined);
          }}
          invalid={invalid}
          error={error}
          previewError={previewError}
          progress={progress}
          status={status}
          onSelectPreset={(id) => {
            const preset = [...BUILTIN_EXPORTS, ...custom].find((p) => p.id === id);
            applyPresetSettings(preset?.settings ?? { ...settings, preset: undefined, fitInstagram: undefined }, id);
          }}
          onPatch={patch}
          onSavePreset={savePreset}
          onDeletePreset={() => {
            setSettings((st) => ({ designExportPresets: (st.designExportPresets ?? []).filter((p) => p.id !== choice) }));
            setChoice('');
          }}
          onPickFolder={() =>
            void chooseFolder()
              .then((dir) => dir && setFolder(dir))
              .catch((err) => setError(message(err)))
          }
          onClearFolder={() => setFolder(undefined)}
          onExport={() => void run()}
          onCancel={cancelExport}
        />
      )}
    </div>
  );
}
