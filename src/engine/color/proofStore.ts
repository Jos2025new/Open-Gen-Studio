import { useSyncExternalStore } from 'react';
import type { DesignDoc } from '../types';
import { loadProfileBytes, profileSummaryOf, resolveDocColor } from './profiles';
import { buildProofLut33, getCachedProofLut } from './proofEngine';
import { DEFAULT_PROOF_VIEW, type ProofLut33, type ProofViewState } from './proofTypes';
import type { ProfileId } from './types';

/* Ephemeral per-document soft-proof / gamut-warning view state store (T3). Never mutates document or export pixels. */

const DISPLAY_PROFILE: ProfileId = 'builtin:srgb';
const states = new Map<string, ProofViewState>();
const listeners = new Set<() => void>();
const inflight = new Map<string, Promise<ProofLut33>>();
let version = 0;

function emit() {
  version++;
  for (const fn of listeners) fn();
}

function getProofView(docId: string): ProofViewState {
  return states.get(docId) ?? DEFAULT_PROOF_VIEW;
}

function proofLutKey(workingProfile: ProfileId, view: ProofViewState): string {
  return `${workingProfile}|${view.proofProfile}|${DISPLAY_PROFILE}|${view.intent}|${view.bpc ? 1 : 0}`;
}

async function ensureProofLut(doc: DesignDoc, view = getProofView(doc.id)): Promise<ProofLut33> {
  const color = resolveDocColor(doc);
  const key = proofLutKey(color.workingProfile, view);
  const cached = getCachedProofLut(key);
  if (cached) return cached;
  let pending = inflight.get(key);
  if (!pending) {
    pending = (async () => {
      const [workingBytes, proofBytes, displayBytes] = await Promise.all([
        loadProfileBytes(color.workingProfile),
        loadProfileBytes(view.proofProfile),
        loadProfileBytes(DISPLAY_PROFILE),
      ]);
      const lut = await buildProofLut33(key, {
        workingBytes,
        proofBytes,
        displayBytes,
        intent: view.intent,
        bpc: view.bpc,
      });
      emit();
      return lut;
    })().finally(() => inflight.delete(key));
    inflight.set(key, pending);
  }
  return pending;
}

export function peekProofLut(doc: DesignDoc, view = getProofView(doc.id)): ProofLut33 | undefined {
  if (!view.enabled && !view.gamutWarning) return undefined;
  const color = resolveDocColor(doc);
  const key = proofLutKey(color.workingProfile, view);
  const cached = getCachedProofLut(key);
  if (!cached && !inflight.has(key)) void ensureProofLut(doc, view).catch(() => undefined);
  return cached;
}

export async function setProofView(
  doc: DesignDoc,
  patch: Partial<ProofViewState>,
): Promise<ProofViewState> {
  const prev = getProofView(doc.id);
  const next: ProofViewState = { ...prev, ...patch };
  states.set(doc.id, next);
  emit();
  if (next.enabled || next.gamutWarning) {
    await ensureProofLut(doc, next);
  }
  return next;
}

export function inspectProofView(doc: DesignDoc) {
  const view = getProofView(doc.id);
  const color = resolveDocColor(doc);
  const proofSummary = profileSummaryOf(view.proofProfile, color.profileDeps);
  const key = proofLutKey(color.workingProfile, view);
  return {
    doc: doc.id,
    enabled: view.enabled,
    gamut_warning: view.gamutWarning,
    proof_profile: view.proofProfile,
    proof_profile_name: proofSummary?.name ?? view.proofProfile,
    working_profile: color.workingProfile,
    display_profile: DISPLAY_PROFILE,
    intent: view.intent,
    bpc: view.bpc,
    alarm_color: view.alarmColor,
    lut_ready: Boolean(getCachedProofLut(key)),
  };
}

function subscribeProofView(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useProofView(docId: string): { view: ProofViewState; version: number } {
  const v = useSyncExternalStore(subscribeProofView, () => version, () => version);
  return { view: getProofView(docId), version: v };
}
