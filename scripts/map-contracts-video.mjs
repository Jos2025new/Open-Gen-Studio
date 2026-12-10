/** Registered by map-contracts.mjs; source and prompting sides must stay aligned. */
export default [
  {
    id: 'video-frame-rules',
    what: 'Las restricciones de fotogramas se declaran por adaptador y se validan con referencias, vídeo fuente y resolución efectivos; los modelos sin reglas conservan su ruta anterior.',
    sides: [
      ['src/engine/types.ts', 'frameRules?:'],
      ['src/engine/params/inputs.ts', 'export function videoInputProblem'],
      ['src/engine/params/inputs.ts', 'export function routeVideoInputs'],
      ['src/engine/sendInputs.ts', "kind === 'video' && schema.slots.frameRules"],
      ['src/engine/directActions.ts', 'sourceVideo: false'],
      ['src/engine/planSteps/media.ts', 'sourceVideo: false'],
      ['src/engine/planFix.ts', 'export function videoFix'],
      ['src/engine/flow/run.ts', 'nodePreviewInputProblem(step'],
      ['src/engine/planSteps/graph.ts', 'sourceVideo: false'],
      ['src/engine/agent/providerFit.ts', 'sourceVideo: false'],
      ['src/engine/providers/nanogpt.ts', 'const frameRules ='],
      ['src/engine/providers/openrouter.ts', 'export const openrouter'],
    ],
    tests: ['tests/video-frame-rules.test.ts', 'tests/video-frame-executor.test.ts', 'tests/video-frame-callers.test.ts', 'tests/video-frame-fixes.test.ts', 'tests/nanogpt-frames.test.ts', 'tests/openrouter-refs.test.ts'],
  },
  {
    id: 'recurring-visual-continuity',
    what: 'Las propuestas nuevas del agente declaran todos los consumidores de sujetos recurrentes; los planes antiguos conservan compatibilidad y el estilo llega a cada shot.',
    sides: [
      ['src/engine/continuity.ts', 'export function recurringSubjectErrors'],
      ['src/engine/plan.ts', 'ctx.strictContinuity'],
      ['src/engine/planSteps/inspect.ts', 'if (step.settings.shots)'],
      ['src/engine/agent/runtimeShared.ts', 'strictContinuity:'],
      ['src/engine/sendInputs.ts', 'schema.slots.shots?.exclusivePrompt'],
      ['src/engine/subjectPrompts.ts', 'export function mapSubjectPrompts'],
    ],
    tests: ['tests/plan-visual-continuity.test.ts', 'tests/agent-direct-model.test.ts', 'tests/subjects-shots.test.ts'],
  },
  {
    id: 'shared-video-direction',
    what: 'Todos los modos reciben dirección de video común; la guía amplía cámara, física, multirreferencia y transiciones respetando el estilo y las entradas disponibles.',
    sides: [
      ['src/engine/procedure.ts', 'export const VIDEO_DIRECTION_POLICY'],
      ['src/engine/agent/systemPrompt.ts', '${VIDEO_DIRECTION_POLICY}'],
      ['src/engine/guides/directing.md', 'Transitions: a beat is an action interval'],
      ['src/engine/skills/catalog.ts', 'Follow the requested aspect, medium and style'],
    ],
    tests: ['tests/video-direction-policy.test.ts'],
  },
  {
    id: 'video-director-and-audio-trim',
    what: 'VideoDirectorBar sin contaminar el prompt con cámara ni mezclar roles First/Last, y recorte WAV PCM16 local ($0) en QuickMediaTrim con comando studio.audio.trim_wav.',
    sides: [
      ['src/components/composer/VideoDirectorBar.tsx', 'export function VideoDirectorBar'],
      ['src/components/composer/videoDirector.ts', 'applyCameraMove'],
      ['src/lib/audioTrim.ts', 'export function encodeWavPcm16'],
      ['src/components/assets/QuickMediaTrim.tsx', 'export function QuickMediaTrim'],
      ['src/engine/audioTrim.commands.ts', 'studio.audio.trim_wav'],
    ],
    tests: ['tests/f1-media-quick.test.ts', 'tests/adversarial-ux-f1-audio.test.ts'],
  },
];
