import type { DocColorSettings } from '../color/types';
import type { KitBoard, TokenRef } from '../libraryTypes';
import type { Layer, LayerGroup } from '../types';
import type { RememberedExport } from './exportSettings';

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
  /** Guides dragged from the rulers, in page units: vertical lines at x, horizontal lines at y. */
  guides?: { x: number[]; y: number[] };
  activeLayerId: string | null;
  /** Working-copy link to a Library entry (`view: 'studio'` hides it from the full Designer). */
  library?: { subjectId: string; versionId: string; docRev?: string; view?: 'studio' };
  /** Preserved when a Studio-only working doc is detached so it stays hidden from the full Designer. */
  view?: 'studio';
  /** Its layers as elements of that entry's graph. */
  board?: KitBoard;
  /** Document color setup (working/source ICC profile, precision, policy); absent = legacy sRGB 8-bit. */
  color?: DocColorSettings;
  lastExport?: RememberedExport;
  createdAt: number;
  updatedAt: number;
}
