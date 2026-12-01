export type CameraMoveId = 'static' | 'dolly-in' | 'dolly-out' | 'orbit' | 'crane-up' | 'pan' | 'handheld';

export interface CameraMovePreset {
  id: CameraMoveId;
  label: string;
  directive: string;
}

export const CAMERA_MOVES: readonly CameraMovePreset[] = [
  { id: 'static', label: 'Static', directive: 'Static locked-off camera' },
  { id: 'dolly-in', label: 'Dolly in', directive: 'Smooth slow dolly in toward subject' },
  { id: 'dolly-out', label: 'Dolly out', directive: 'Smooth dolly out revealing scene' },
  { id: 'orbit', label: 'Orbit', directive: 'Slow 360-degree camera orbit around subject' },
  { id: 'crane-up', label: 'Crane up', directive: 'Sweeping crane up rising high' },
  { id: 'pan', label: 'Pan', directive: 'Steady horizontal camera pan' },
  { id: 'handheld', label: 'Handheld', directive: 'Natural handheld camera movement' },
];

const CAMERA_TAG_RE = /(?:^|\s)\[Camera:\s*([^\]]+)\]/i;

/** Detect which Camera move preset is currently embedded in a prompt, if any. */
export function detectCameraMove(prompt: string): CameraMoveId | null {
  const match = CAMERA_TAG_RE.exec(prompt);
  if (!match) return null;
  const raw = match[1].trim().toLowerCase();
  const hit = CAMERA_MOVES.find((m) => m.directive.toLowerCase() === raw || m.label.toLowerCase() === raw || m.id === raw);
  return hit?.id ?? null;
}

/**
 * Add, replace, or toggle off a reversible `[Camera: ...]` directive in the prompt
 * without overwriting or disturbing the user's own text.
 */
export function applyCameraMove(prompt: string, moveId: CameraMoveId): string {
  const preset = CAMERA_MOVES.find((m) => m.id === moveId);
  if (!preset) return prompt;
  const current = detectCameraMove(prompt);
  const stripped = prompt.replace(/\s*\[Camera:\s*[^\]]+\]/gi, '').trim();
  if (current === moveId) return stripped;
  const tag = `[Camera: ${preset.directive}]`;
  return stripped ? `${stripped} ${tag}` : tag;
}
