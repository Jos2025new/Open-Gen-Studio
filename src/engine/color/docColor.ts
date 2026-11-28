import { setDoc } from '../../store/store';
import type { DesignDoc, Layer, VectorShape } from '../types';
import { getDoc, mutateDoc } from '../design/actions';
import * as D from '../design/doc';
import { record } from '../design/history';
import { getBuffer, setBuffer } from '../design/raster';
import { convertHexColor, convertRgba8 } from './lcmsEngine';
import { convertColorValueForWorkingProfile } from './paint';
import { isValidProfileId, loadProfileBytes, profileSummaryOf, resolveDocColor } from './profiles';
import type {
  ColorPrecision,
  DocColorSettings,
  MissingProfilePolicy,
  ProfileId,
  ProfileSummary,
  RenderingIntent,
} from './types';

/* Document color inspection, setup, profile assignment (values retained) and profile conversion (LittleCMS). */

export interface DocColorReport {
  doc: string;
  working_profile: ProfileId;
  working_profile_name: string;
  working_space: string;
  source_profile: ProfileId | null;
  source_profile_name: string | null;
  precision: ColorPrecision;
  effective_composition_precision: '8-bit';
  missing_profile_policy: MissingProfilePolicy;
  intent: RenderingIntent;
  bpc: boolean;
  effective_channels: string[];
  profile_deps: ProfileSummary[];
  layers: Array<{
    id: string;
    name: string;
    type: Layer['type'];
    source_profile: ProfileId | null;
    working_profile: ProfileId;
  }>;
}

function channelsForSpace(space: string): string[] {
  if (space === 'CMYK') return ['C', 'M', 'Y', 'K', 'A'];
  if (space === 'GRAY') return ['G', 'A'];
  if (space === 'LAB') return ['L', 'a', 'b', 'A'];
  return ['R', 'G', 'B', 'A'];
}

function withProfileDep(color: DocColorSettings, profileId: ProfileId): ProfileSummary[] | undefined {
  const summary = profileSummaryOf(profileId, color.profileDeps);
  if (!summary || summary.builtin) return color.profileDeps;
  const rest = (color.profileDeps ?? []).filter((p) => p.id !== profileId);
  return [...rest, summary];
}

export function inspectDocColor(doc: DesignDoc): DocColorReport {
  const color = resolveDocColor(doc);
  const working = profileSummaryOf(color.workingProfile, color.profileDeps);
  const source = color.sourceProfile ? profileSummaryOf(color.sourceProfile, color.profileDeps) : undefined;
  const space = working?.space ?? 'RGB';
  return {
    doc: doc.id,
    working_profile: color.workingProfile,
    working_profile_name: working?.name ?? color.workingProfile,
    working_space: space,
    source_profile: color.sourceProfile ?? null,
    source_profile_name: color.sourceProfileName ?? source?.name ?? null,
    precision: color.precision,
    effective_composition_precision: '8-bit',
    missing_profile_policy: color.missingProfilePolicy,
    intent: color.intent,
    bpc: color.bpc,
    effective_channels: channelsForSpace(space),
    profile_deps: color.profileDeps ?? [],
    layers: doc.layers.map((l) => ({
      id: l.id,
      name: l.name,
      type: l.type,
      source_profile: l.type === 'raster' ? (l.color?.sourceProfile ?? null) : null,
      working_profile: l.type === 'raster' ? (l.color?.workingProfile ?? color.workingProfile) : color.workingProfile,
    })),
  };
}

export function setDocColorSetup(
  sessionId: string,
  docId: string,
  patch: Partial<{
    precision: ColorPrecision;
    missingProfilePolicy: MissingProfilePolicy;
    intent: RenderingIntent;
    bpc: boolean;
  }>,
): DocColorReport {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('That document is not in this session.');
  const cur = resolveDocColor(doc);
  const next: DocColorSettings = {
    ...cur,
    ...(patch.precision !== undefined ? { precision: patch.precision } : {}),
    ...(patch.missingProfilePolicy !== undefined ? { missingProfilePolicy: patch.missingProfilePolicy } : {}),
    ...(patch.intent !== undefined ? { intent: patch.intent } : {}),
    ...(patch.bpc !== undefined ? { bpc: patch.bpc } : {}),
  };
  mutateDoc(sessionId, docId, (d) => D.touch({ ...d, color: next }));
  return inspectDocColor(getDoc(sessionId, docId)!);
}

/** Assigns a working profile to the document while retaining exact pixel and paint sample values. */
export async function assignDocProfile(sessionId: string, docId: string, profileId: string): Promise<DocColorReport> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('That document is not in this session.');
  if (!isValidProfileId(profileId)) throw new Error(`Unknown profile "${profileId}".`);
  // Ensure the profile exists and is readable (also populates summary metadata for custom profiles).
  await loadProfileBytes(profileId);
  const cur = resolveDocColor(doc);
  const deps = withProfileDep(cur, profileId);
  const next: DocColorSettings = {
    ...cur,
    workingProfile: profileId,
    ...(deps?.length ? { profileDeps: deps } : {}),
  };
  mutateDoc(sessionId, docId, (d) => D.touch({ ...d, color: next }));
  return inspectDocColor(getDoc(sessionId, docId)!);
}

async function convertShapeColors(
  shape: VectorShape,
  srcProfile: ProfileId,
  dstProfile: ProfileId,
  srcBytes: Uint8Array,
  dstBytes: Uint8Array,
  intent: RenderingIntent,
  bpc: boolean,
): Promise<VectorShape> {
  let changed = false;
  let fill = shape.fill;
  let fillColor = shape.fillColor;
  let stroke = shape.stroke;
  let strokeColor = shape.strokeColor;
  let fillGradient = shape.fillGradient;
  let strokeGradient = shape.strokeGradient;

  if (fillColor) {
    const nextCv = await convertColorValueForWorkingProfile(fillColor, srcProfile, dstProfile, intent, bpc);
    fillColor = nextCv;
    if (nextCv.hex) fill = nextCv.hex;
    changed = true;
  } else if (typeof fill === 'string' && fill.startsWith('#')) {
    const next = await convertHexColor(fill, srcBytes, dstBytes, intent, bpc);
    if (next !== fill) { fill = next; changed = true; }
  }

  if (strokeColor) {
    const nextCv = await convertColorValueForWorkingProfile(strokeColor, srcProfile, dstProfile, intent, bpc);
    strokeColor = nextCv;
    if (nextCv.hex) stroke = nextCv.hex;
    changed = true;
  } else if (typeof stroke === 'string' && stroke.startsWith('#')) {
    const next = await convertHexColor(stroke, srcBytes, dstBytes, intent, bpc);
    if (next !== stroke) { stroke = next; changed = true; }
  }

  const convertStops = async (grad: NonNullable<VectorShape['fillGradient']>) => {
    let gradChanged = false;
    const stops = await Promise.all(grad.stops.map(async (st) => {
      if (st.colorValue) {
        const nextCv = await convertColorValueForWorkingProfile(st.colorValue, srcProfile, dstProfile, intent, bpc);
        gradChanged = true;
        return { ...st, colorValue: nextCv, color: nextCv.hex ?? st.color };
      }
      if (!st.color.startsWith('#')) return st;
      const next = await convertHexColor(st.color, srcBytes, dstBytes, intent, bpc);
      if (next !== st.color) { gradChanged = true; return { ...st, color: next }; }
      return st;
    }));
    if (gradChanged) changed = true;
    return gradChanged ? { ...grad, stops } : grad;
  };

  if (fillGradient?.stops?.length) fillGradient = await convertStops(fillGradient);
  if (strokeGradient?.stops?.length) strokeGradient = await convertStops(strokeGradient);

  return changed
    ? {
      ...shape,
      fill,
      stroke,
      ...(fillColor ? { fillColor } : {}),
      ...(strokeColor ? { strokeColor } : {}),
      ...(fillGradient ? { fillGradient } : {}),
      ...(strokeGradient ? { strokeGradient } : {}),
    }
    : shape;
}

async function convertCanvasRgba(
  canvas: HTMLCanvasElement,
  srcBytes: Uint8Array,
  dstBytes: Uint8Array,
  intent: RenderingIntent,
  bpc: boolean,
): Promise<HTMLCanvasElement | null> {
  if (typeof document === 'undefined') return null;
  const ctx = canvas.getContext('2d');
  if (!ctx || canvas.width <= 0 || canvas.height <= 0) return null;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const converted = await convertRgba8(img.data, srcBytes, dstBytes, intent, bpc);
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const outCtx = out.getContext('2d');
  if (!outCtx) return null;
  const outData = outCtx.createImageData(canvas.width, canvas.height);
  outData.data.set(converted);
  outCtx.putImageData(outData, 0, 0);
  return out;
}

/** Converts the document's raster buffers, vector/text paint colors, and background to the target RGB working profile. */
export async function convertDocProfile(
  sessionId: string,
  docId: string,
  targetProfileId: string,
  opts?: { intent?: RenderingIntent; bpc?: boolean },
): Promise<DocColorReport> {
  const doc = getDoc(sessionId, docId);
  if (!doc) throw new Error('That document is not in this session.');
  if (!isValidProfileId(targetProfileId)) throw new Error(`Unknown profile "${targetProfileId}".`);

  const cur = resolveDocColor(doc);
  const intent = opts?.intent ?? cur.intent;
  const bpc = opts?.bpc ?? cur.bpc;
  const [srcBytes, dstBytes] = await Promise.all([
    loadProfileBytes(cur.workingProfile),
    loadProfileBytes(targetProfileId),
  ]);
  const dstSummary = profileSummaryOf(targetProfileId, cur.profileDeps);
  if (dstSummary && dstSummary.space !== 'RGB') {
    throw new Error(`Document working profile conversion currently requires an RGB profile (got ${dstSummary.space}).`);
  }

  const sameProfile = cur.workingProfile === targetProfileId;
  const convertedCanvases = new Map<string, HTMLCanvasElement>();
  let nextBackground = doc.background;
  let nextLayers = doc.layers;

  if (!sameProfile) {
    if (typeof doc.background === 'string' && doc.background.startsWith('#')) {
      nextBackground = await convertHexColor(doc.background, srcBytes, dstBytes, intent, bpc);
    }
    nextLayers = await Promise.all(doc.layers.map(async (layer): Promise<Layer> => {
      if (layer.type === 'text') {
        let color = layer.color;
        let colorValue = layer.colorValue;
        let runs = layer.runs;
        let changed = false;
        if (colorValue) {
          colorValue = await convertColorValueForWorkingProfile(colorValue, cur.workingProfile, targetProfileId, intent, bpc);
          if (colorValue.hex) color = colorValue.hex;
          changed = true;
        } else if (layer.color.startsWith('#')) {
          const next = await convertHexColor(layer.color, srcBytes, dstBytes, intent, bpc);
          if (next !== layer.color) { color = next; changed = true; }
        }
        if (runs?.length) {
          runs = await Promise.all(runs.map(async (r) => {
            if (r.colorValue) {
              const nextCv = await convertColorValueForWorkingProfile(r.colorValue, cur.workingProfile, targetProfileId, intent, bpc);
              changed = true;
              return { ...r, colorValue: nextCv, color: nextCv.hex ?? r.color };
            }
            if (r.color?.startsWith('#')) {
              const next = await convertHexColor(r.color, srcBytes, dstBytes, intent, bpc);
              if (next !== r.color) { changed = true; return { ...r, color: next }; }
            }
            return r;
          }));
        }
        return changed ? { ...layer, color, ...(colorValue ? { colorValue } : {}), ...(runs ? { runs } : {}) } : layer;
      }
      if (layer.type === 'vector') {
        const shapes = await Promise.all(
          layer.shapes.map((s) => convertShapeColors(s, cur.workingProfile, targetProfileId, srcBytes, dstBytes, intent, bpc)),
        );
        return { ...layer, shapes };
      }
      if (layer.type === 'raster') {
        const buf = getBuffer(layer.id);
        let rev = layer.rev;
        if (buf) {
          const nextBuf = await convertCanvasRgba(buf, srcBytes, dstBytes, intent, bpc);
          if (nextBuf) {
            convertedCanvases.set(layer.id, nextBuf);
            rev = layer.rev + 1;
          }
        }
        const pageFill = layer.pageFill?.color.startsWith('#')
          ? { ...layer.pageFill, color: await convertHexColor(layer.pageFill.color, srcBytes, dstBytes, intent, bpc) }
          : layer.pageFill;
        return {
          ...layer,
          rev,
          ...(pageFill ? { pageFill } : {}),
          color: { ...layer.color, workingProfile: targetProfileId },
        };
      }
      return layer;
    }));
  }

  const deps = withProfileDep(cur, targetProfileId);
  const nextColor: DocColorSettings = {
    ...cur,
    workingProfile: targetProfileId,
    intent,
    bpc,
    ...(deps?.length ? { profileDeps: deps } : {}),
  };

  record(doc);
  for (const [layerId, canvas] of convertedCanvases) setBuffer(layerId, canvas);
  setDoc(sessionId, docId, () => D.touch({
    ...doc,
    background: nextBackground,
    layers: nextLayers,
    color: nextColor,
  }));
  return inspectDocColor(getDoc(sessionId, docId)!);
}
