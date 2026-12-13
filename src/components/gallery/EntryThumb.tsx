import { useEffect, useRef, useState } from 'react';
import { swatchGrid, templateDoc } from '../../engine/libraryThumb';
import { renderDocThumb } from '../../engine/design/docThumb';
import type { DesignDoc, Subject } from '../../engine/types';

/** A palette's colours as equal bands or a grid that fills the thumbnail. */
export function Swatches({ colors }: { colors: string[] }) {
  const { cols, rows } = swatchGrid(colors.length);
  return <span className="glyph-swatches" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)`, gridTemplateRows: `repeat(${rows}, 1fr)` }}>{colors.map((c) => <i key={c} style={{ background: c }} />)}</span>;
}

/** A document's page, drawn once it is on screen. `doc` may come late (a template's saved page is read first). */
export function DocThumb({ doc, guides }: { doc: DesignDoc | null | undefined; guides?: boolean }) {
  const host = useRef<HTMLSpanElement>(null), [src, setSrc] = useState<HTMLCanvasElement | null>(null), [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = host.current;
    if (seen || !el) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setSeen(true); io.disconnect(); } });
    io.observe(el);
    return () => io.disconnect();
  }, [seen]);
  useEffect(() => {
    if (!seen || !doc) return;
    let live = true;
    void renderDocThumb(doc, { guides }).then((c) => { if (live) setSrc(c); }, () => undefined);
    return () => { live = false; };
  }, [seen, doc, guides]);
  const paint = (el: HTMLCanvasElement | null) => {
    if (!el || !src) return;
    el.width = src.width; el.height = src.height;
    el.getContext('2d')?.drawImage(src, 0, 0);
  };
  return <span ref={host} className="glyph-page">{src ? <canvas ref={paint} aria-hidden="true" /> : null}</span>;
}

/** A template's own saved page (or its guide lines), read from its current version. */
export function TemplateThumb({ item, guides }: { item: Subject; guides: boolean }) {
  const [doc, setDoc] = useState<DesignDoc | null>(null);
  useEffect(() => {
    let live = true;
    void templateDoc(item).then((d) => { if (live) setDoc(d); });
    return () => { live = false; };
  }, [item.versionId]);
  return <DocThumb doc={doc} guides={guides} />;
}
