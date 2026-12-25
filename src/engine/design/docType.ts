import type { DocColorSettings } from '../color/types';
import type { KitBoard, TokenRef } from '../libraryTypes';
import type { Layer, LayerGroup } from '../types';
import type { ElementCollection } from './elementPacks';
import type { RememberedExport } from './exportSettings';

/** Semantic role of a page (drives Outline hierarchy, numbering defaults, and PDF bookmarks). */
export type PageRole = 'cover' | 'toc' | 'section' | 'body' | 'appendix' | 'back-cover';

/** Structural document metadata propagated to Outline and PDF export. */
export interface DocMeta {
  subtitle?: string;
  author?: string;
  subject?: string;
  language?: string;
}

/** A page on the infinite canvas (Inkscape page, Illustrator artboard): a named rectangle with an optional fill. */
export interface Page {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  background: string | null;
  role?: PageRole;
  excludeFromOutline?: boolean;
  excludeFromNumbering?: boolean;
}

/** A Figma/Illustrator column or row layout grid overlay applied to pages. */
export interface LayoutGrid {
  id: string;
  kind: 'columns' | 'rows';
  count: number;
  gutter: number;
  margin: number;
  color?: string;
  visible?: boolean;
}

/** Per-document grid override (when set, overrides the global UI grid spacing/visibility). */
export interface DocGrid {
  size?: number;
  visible?: boolean;
  color?: string;
}

/** A live global color swatch in a document: editing its value updates every bound shape, text, and background. */
export interface GlobalColor {
  id: string;
  name: string;
  value: string;
}

/** Linear opacity fade mask applied to a layer (normalized 0..1 coordinates within the layer box). */
export interface FadeMask {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  fromOpacity: number;
  toOpacity: number;
}

export interface DesignDoc {
  id: string;
  name: string;
  width: number;
  height: number;
  background: string | null;
  backgroundToken?: TokenRef;
  /** The mode its token values are taken in (Dark); absent = the tokens' own values. */
  tokenMode?: string;
  layers: Layer[];
  /** Layer folders: a name for a run of layers that hide, lock, select and move together. */
  groups?: LayerGroup[];
  paintMode?: 'drawing' | 'design';
  /** Guides dragged from the rulers, in world units: vertical lines at x, horizontal lines at y, optional color. */
  guides?: { x: number[]; y: number[]; color?: string };
  /** Optional live global color swatches bound via fillToken / strokeToken / colorToken / backgroundToken. */
  globalColors?: GlobalColor[];
  /** Optional per-document grid settings and column/row layout grids. */
  grid?: DocGrid;
  layoutGrids?: LayoutGrid[];
  /** Custom and imported vector element collections saved inside the document. */
  elementPacks?: ElementCollection[];
  activeLayerId: string | null;
  /** Working-copy link to a Library entry (`view: 'studio'` hides it from the full Designer). */
  library?: { subjectId: string; versionId: string; docRev?: string; view?: 'studio' };
  /** Preserved when a Studio-only working doc is detached so it stays hidden from the full Designer. */
  view?: 'studio';
  /** Its layers as elements of that entry's graph. */
  board?: KitBoard;
  /** Document color setup (working/source ICC profile, precision, policy); absent = legacy sRGB 8-bit. */
  color?: DocColorSettings;
  /** Optional document color tag for visual organization (e.g. '#ef4444'). */
  colorTag?: string;
  /** Document pixel density in pixels per inch (defaults to 72/96 when absent). */
  dpi?: number;
  lastExport?: RememberedExport;
  /** Optional structural metadata (subtitle, author, subject, language) for Outline & PDF export. */
  meta?: DocMeta;
  /** Optional metadata for page 1 (name/origin/semantic props when customized); absent = 'Page 1' at (0, 0). */
  page1?: {
    name?: string;
    x?: number;
    y?: number;
    role?: PageRole;
    excludeFromOutline?: boolean;
    excludeFromNumbering?: boolean;
  };
  /** Extra pages after page 1. Absent = a single-page doc, identical to legacy documents. */
  pages?: Page[];
  /** Currently active page id (defaults to 'page-1'). */
  activePageId?: string;
  /** Epoch ms when the document was moved to Trash (absent for active documents). */
  trashedAt?: number;
  createdAt: number;
  updatedAt: number;
}
