import type { InputSlots } from '../../engine/types';

export type CameraMoveId = 'static' | 'dolly-in' | 'dolly-out' | 'orbit' | 'crane-up' | 'pan' | 'handheld';

export interface PrimaryVideoImageRole {
  role: 'firstFrame' | 'keyframe' | 'reference' | 'none';
  label: string;
  tip: string;
  disabled?: boolean;
}

/**
 * Determine the real input role the first image attachment plays for the active video model,
 * matching `routeVideoInputs` (`src/engine/params/inputs.ts`) so the UI never promises
 * "First frame" when the payload will actually send a keyframe or reference image.
 */
export function primaryVideoImageRole(
  slots: InputSlots | undefined,
  hasExtraImageRefs = false,
): PrimaryVideoImageRole {
  if (!slots) {
    return { role: 'firstFrame', label: 'First frame', tip: 'Opening frame (model schema loading)' };
  }
  if (slots.keyframes) {
    return {
      role: 'keyframe',
      label: 'Start keyframe',
      tip: 'Sent as the opening keyframe in this model’s keyframe sequence',
    };
  }
  if (slots.firstFrame && (!(slots.frameRules?.refsWithFirst === false && hasExtraImageRefs) || !(slots.images || slots.mixedRefs))) {
    return {
      role: 'firstFrame',
      label: 'First frame',
      tip: 'Sent as the explicit opening frame (firstFrame) of the video',
    };
  }
  if (slots.images || slots.mixedRefs) {
    return {
      role: 'reference',
      label: 'Reference image',
      tip:
        slots.frameRules?.refsWithFirst === false && hasExtraImageRefs
          ? 'This model does not combine First frame with extra references; images are sent as references'
          : 'This model has no dedicated First frame slot; image is sent as a reference',
    };
  }
  return {
    role: 'none',
    label: 'First frame',
    tip: 'This model does not accept input images',
    disabled: true,
  };
}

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
  const stripped = prompt.replace(/ *\[Camera:\s*([^\]]+)\]/gi, (tag, raw: string) => CAMERA_MOVES.some((m) => [m.directive, m.label, m.id].some((v) => v.toLowerCase() === raw.trim().toLowerCase())) ? '' : tag).trim();
  if (current === moveId) return stripped;
  const tag = `[Camera: ${preset.directive}]`;
  return stripped ? `${stripped} ${tag}` : tag;
}
