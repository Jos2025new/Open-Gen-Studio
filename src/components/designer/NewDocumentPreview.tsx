import type { ReactNode } from 'react';
import type { DocMarginsPx, NewDocPageLayout } from '../../engine/design/createConfiguredDoc';

export interface NewDocumentPreviewProps {
  /** Aspect-preserving width/height (positive numbers). */
  width: number;
  height: number;
  pxW: number;
  pxH: number;
  background: string | null;
  colorTag: string;
  pageCount: number;
  startPage: number;
  pageLayout: NewDocPageLayout;
  gridCols: number;
  marginsPx: DocMarginsPx;
  bgSlot?: ReactNode;
}

interface PreviewPage {
  x: number;
  y: number;
  w: number;
  h: number;
  num: number;
}

const MAX_PREVIEW_PAGES = 6;

function computePreviewPages(
  w: number,
  h: number,
  count: number,
  startPage: number,
  layout: NewDocPageLayout,
  gridCols: number,
): PreviewPage[] {
  const shown = Math.max(1, Math.min(MAX_PREVIEW_PAGES, count));
  const gap = Math.max(w, h) * 0.14;
  const out: PreviewPage[] = [];

  if (layout === 'row') {
    for (let i = 0; i < shown; i++) {
      out.push({ x: i * (w + gap), y: 0, w, h, num: startPage + i });
    }
  } else if (layout === 'column') {
    for (let i = 0; i < shown; i++) {
      out.push({ x: 0, y: i * (h + gap), w, h, num: startPage + i });
    }
  } else if (layout === 'spreads') {
    if (shown === 1) {
      out.push({ x: 0, y: 0, w, h, num: startPage });
    } else {
      out.push({ x: w, y: 0, w, h, num: startPage });
      let y = h + gap;
      for (let i = 1; i < shown; i += 2) {
        out.push({ x: 0, y, w, h, num: startPage + i });
        if (i + 1 < shown) {
          out.push({ x: w, y, w, h, num: startPage + i + 1 });
        }
        y += h + gap;
      }
    }
  } else {
    const cols = Math.max(1, Math.min(6, gridCols || Math.ceil(Math.sqrt(shown))));
    for (let i = 0; i < shown; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      out.push({ x: col * (w + gap), y: row * (h + gap), w, h, num: startPage + i });
    }
  }
  return out;
}

/** Live schematic preview of the document being configured in Advance mode. */
export function NewDocumentPreview(p: NewDocumentPreviewProps) {
  const ratio = p.width > 0 && p.height > 0 ? p.width / p.height : 1;
  const baseH = 100;
  const baseW = Math.max(24, Math.min(280, Math.round(baseH * ratio * 10) / 10));
  const pageCount = Math.max(1, Math.min(50, Math.round(p.pageCount) || 1));
  const startPage = Math.max(1, Math.min(999, Math.round(p.startPage) || 1));
  const pages = computePreviewPages(baseW, baseH, pageCount, startPage, p.pageLayout, p.gridCols);

  const maxX = Math.max(...pages.map((pg) => pg.x + pg.w));
  const maxY = Math.max(...pages.map((pg) => pg.y + pg.h));
  const pad = Math.max(maxX, maxY) * 0.1;
  const vbW = maxX + pad * 2;
  const vbH = maxY + pad * 2;

  const refW = p.pxW > 0 ? p.pxW : 1;
  const refH = p.pxH > 0 ? p.pxH : 1;
  const margins = p.marginsPx ?? { top: 0, bottom: 0, left: 0, right: 0 };
  const mTop = Math.min(0.5, Math.max(0, (margins.top || 0) / refH)) * baseH;
  const mBottom = Math.min(0.5, Math.max(0, (margins.bottom || 0) / refH)) * baseH;
  const mLeft = Math.min(0.5, Math.max(0, (margins.left || 0) / refW)) * baseW;
  const mRight = Math.min(0.5, Math.max(0, (margins.right || 0) / refW)) * baseW;

  const strokeW = Math.max(0.8, Math.max(vbW, vbH) * 0.006);
  const guideW = Math.max(0.7, Math.max(vbW, vbH) * 0.005);
  const dash = `${guideW * 4} ${guideW * 3}`;
  const fontSize = Math.max(9, Math.min(18, Math.min(baseW, baseH) * 0.18));
  const extraPages = pageCount > MAX_PREVIEW_PAGES ? pageCount - MAX_PREVIEW_PAGES : 0;

  return (
    <div className="new-doc-preview-box" aria-label="Document preview">
      {p.colorTag && (
        <span
          className="new-doc-preview-tag"
          style={{ background: p.colorTag }}
          aria-hidden="true"
        />
      )}
      <svg
        className="new-doc-preview-svg"
        viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Preview ${p.pxW} by ${p.pxH} pixels, ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}`}
      >
        <defs>
          <pattern id="nd-checker" width="12" height="12" patternUnits="userSpaceOnUse">
            <rect width="12" height="12" fill="#e5e7eb" />
            <rect width="6" height="6" fill="#cbd5e1" />
            <rect x="6" y="6" width="6" height="6" fill="#cbd5e1" />
          </pattern>
        </defs>

        {pages.map((pg) => (
          <g key={pg.num}>
            <rect
              x={pg.x}
              y={pg.y}
              width={pg.w}
              height={pg.h}
              fill={p.background ?? 'url(#nd-checker)'}
              stroke="rgba(15, 23, 42, 0.28)"
              strokeWidth={strokeW}
              rx={strokeW * 1.2}
            />
            {mLeft > 0 && (
              <line
                x1={pg.x + mLeft}
                y1={pg.y}
                x2={pg.x + mLeft}
                y2={pg.y + pg.h}
                stroke="#0ea5e9"
                strokeWidth={guideW}
                strokeDasharray={dash}
              />
            )}
            {mRight > 0 && (
              <line
                x1={pg.x + pg.w - mRight}
                y1={pg.y}
                x2={pg.x + pg.w - mRight}
                y2={pg.y + pg.h}
                stroke="#0ea5e9"
                strokeWidth={guideW}
                strokeDasharray={dash}
              />
            )}
            {mTop > 0 && (
              <line
                x1={pg.x}
                y1={pg.y + mTop}
                x2={pg.x + pg.w}
                y2={pg.y + mTop}
                stroke="#0ea5e9"
                strokeWidth={guideW}
                strokeDasharray={dash}
              />
            )}
            {mBottom > 0 && (
              <line
                x1={pg.x}
                y1={pg.y + pg.h - mBottom}
                x2={pg.x + pg.w}
                y2={pg.y + pg.h - mBottom}
                stroke="#0ea5e9"
                strokeWidth={guideW}
                strokeDasharray={dash}
              />
            )}
            {pageCount > 1 && (
              <text
                x={pg.x + pg.w / 2}
                y={pg.y + pg.h / 2}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={fontSize}
                fontWeight="600"
                fill="rgba(100, 116, 139, 0.72)"
              >
                {pg.num}
              </text>
            )}
          </g>
        ))}
      </svg>
      <div className="new-doc-preview-bar">
        {p.bgSlot && <div className="new-doc-preview-bg-slot">{p.bgSlot}</div>}
        <div className="new-doc-preview-caption num">
          <span>{p.pxW > 0 && p.pxH > 0 ? `${p.pxW} × ${p.pxH}` : 'Invalid'}</span>
          {extraPages > 0 && <span>+{extraPages}</span>}
        </div>
      </div>
    </div>
  );
}
