/** Checked by map.mjs. */
import designerSelection from './map-contracts-designer.mjs';
import videoContracts from './map-contracts-video.mjs';
import uiContracts from './map-contracts-ui.mjs';
import providerContracts from './map-contracts-providers.mjs';
import captureContracts from './map-contracts-capture.mjs';
import nodeContracts from './map-contracts-nodes.mjs';
import sg from './map-contracts-saveguard.mjs';
import keyContracts from './map-contracts-keys.mjs';
import commandContracts from './map-contracts-commands.mjs';
import pageContracts from './map-contracts-pages.mjs';

import externalCli from './map-external-cli.mjs';
import colorManagement from './map-color.mjs';
import webResearchContracts from './map-contracts-web-research.mjs';

export default [
  ...videoContracts,
  ...uiContracts,
  ...designerSelection,
  ...providerContracts,
  ...captureContracts,
  ...nodeContracts,
  ...sg,
  ...keyContracts,
  ...commandContracts,
  ...pageContracts,
  {
    id: 'snap-controls',
    what: 'Snap por modo; alinea cajas con objetivos visibles y compara huecos entre ejes.',
    sides: [
      ['src/engine/design/snap.ts', 'export function equalSpacing'],
      ['src/engine/design/neighbourGaps.ts', 'export function nearestGaps'],
      ['src/engine/design/snapSession.ts', 'this.opts.equalSpacing !== false'],
      ['src/engine/design/snapSession.ts', 'export interface AlignmentGuide'],
      ['src/components/designer/SnapIndicator.tsx', 'data-snap-alignment="true"'],
      ['src/components/designer/Stage.tsx', 'alignments={guideLines.a}'],
      ['src/engine/design/snapNodes.ts', 'export class PathNodeSnapSession'],
      ['src/components/designer/SnapControl.tsx', 'Path nodes'],
      ['src/components/designer/PathNodes.tsx', 'new PathNodeSnapSession(pathNodeTargets'],
      ['src/components/designer/snapIdle.ts', 'export function snapIdleStart'],
      ['src/store/store.ts', 'snapByMode?: SnapByMode'],
    ],
    tests: ['tests/snap-mode.test.ts', 'tests/snap-session.test.ts', 'tests/snap-spacing.test.ts', 'tests/neighbour-gaps.test.ts', 'tests/snap-nodes.test.ts', 'tests/path-node-snap.test.ts', 'tests-e2e/snapping.spec.ts'],
  },
  {
    id: 'paint-mode',
    what: 'ADR 0016: Dibujo/Diseño coincide al crear, abrir y pintar; Dibujo no crea trazos editables.',
    sides: [
      ['src/engine/design/paintMode.ts', 'export function paintModeOf'],
      ['src/engine/design/paintMode.ts', 'export function paintsPixelsDirectly'],
      ['src/engine/design/doc.ts', "paintMode: 'drawing'"],
      ['src/components/designer/tools/paint.tsx', 'const direct = paintsPixelsDirectly(current, target);'],
      ['src/components/designer/StagePaintCommit.ts', 'if (gesture.direct) {'],
      ['src/components/designer/PaintModeToggle.tsx', 'export function PaintModeToggle'],
      ['src/components/designer/tools/move.tsx', '<EditModeToggle />'],
      ['src/engine/design/docActions.ts', 'const restored = keepDocMeta(prev, doc);'],
      ['src/engine/design/docActions.ts', 'const restored = keepDocMeta(next, doc);'],
    ],
    tests: ['tests/paint-mode.test.ts', 'tests/paint-mode-history.test.ts'],
  },
  {
    id: 'drawing-choice',
    what: 'ADR 0016: pintar trazos editables en Dibujo pregunta; cerrar cancela y Ajustes reinicia la preferencia.',
    sides: [
      ['src/engine/design/drawingChoice.ts', 'export function applyDrawingChoice'],
      ['src/components/designer/StagePaintCommit.ts', 'export function drawingChoiceFirst'],
      ['src/components/designer/tools/paint.tsx', 'if (drawingChoiceFirst(sessionId, doc.id, current, erase, { x: e.clientX, y: e.clientY }, p)) return;'],
      ['src/components/designer/DrawingChoice.tsx', "Don&apos;t show again"],
      ['src/engine/design/drawingChoice.ts', 'export function promptAnchor'],
      ['src/engine/notices.ts', "bringBack: 'Ask every time'"],
      ['src/components/shell/settings/BudgetTab.tsx', 'const { muted, text } = useNotice(n.id);'],
    ],
    tests: ['tests/drawing-choice.test.ts', 'tests/drawing-choice-position.test.ts', 'tests/notices-register.test.ts'],
  },
  {
    id: 'eps-import',
    what: 'EPS se convierte solo en el servidor local con gs (-dSAFER, límites y carpeta temporal), y sin gs la app dice cómo instalarlo; el aviso del cliente nombra la misma instalación.',
    sides: [
      ['server/eps.js', "'-dSAFER', '-dBATCH'"],
      ['server/local-store.js', "path === '/eps' && req.method === 'POST'"],
      ['src/lib/imports.ts', 'export const EPS_NEEDS_GHOSTSCRIPT'],
    ],
    tests: ['tests/eps-server.test.ts', 'tests/imports-eps-heic.test.ts'],
  },
  {
    id: 'svg-import',
    what: 'SVG se sanea antes de importarlo editable o aplanarlo a PNG; ambas rutas comparten estructura.',
    sides: [
      ['src/engine/design/svgImport/sanitize.ts', 'export function sanitizeSvg'],
      ['src/engine/design/svgImport/flatten.ts', 'sanitizeSvg(text)'],
      ['src/engine/design/svgImport/index.ts', 'sanitizeSvg(text)'],
      ['src/lib/imports.ts', 'convertSvg'],
    ],
    tests: ['tests/svg-import.test.ts', 'tests/svg-import-resvg.test.ts'],
  },
  {
    id: 'gradient-frame',
    what: 'Un degradado editable se guarda en coordenadas de página y cada forma lo pinta en las suyas (elementMatrix): el canvas, la exportación SVG y el importador usan la misma conversión, así que cae en el mismo sitio en pantalla, en PNG y en el SVG.',
    sides: [
      ['src/engine/design/gradientPaint.ts', 'export function elementMatrix'],
      ['src/engine/design/gradientPaint.ts', 'export function gradientSvg'],
      ['src/engine/design/render.ts', 'gradientStyle(ctx, s.fillGradient, s)'],
      ['src/engine/design/export.ts', 'gradientSvg(s.fillGradient, s, gradId(s, \'f\'), xmlEscape)'],
      ['src/engine/design/svgImport/gradients.ts', 'export function importGradient'],
    ],
    tests: ['tests/gradients.test.ts'],
  },
  {
    id: 'arrowhead-frame',
    what: 'Las puntas de flecha tienen una sola geometría unitaria (punta en 0,0, tres unidades, escala por el grosor): el canvas y el <marker> de la exportación SVG dibujan lo mismo.',
    sides: [
      ['src/engine/design/markers.ts', 'const UNIT'],
      ['src/engine/design/markers.ts', 'export function drawMarker'],
      ['src/engine/design/markers.ts', 'export function markerSvg'],
    ],
    tests: ['tests/markers.test.ts'],
  },
  {
    id: 'path-node-topology',
    what: 'Borrar segmentos y soldar nodos conservan curvas exteriores, tipos e índices elegidos; la barra aplica un solo deshacer.',
    sides: [
      ['src/engine/design/pathNodeOps.ts', 'export function deleteSegments'],
      ['src/engine/design/pathNodeOps.ts', 'export function weldNodes'],
      ['src/components/designer/PathNodes.tsx', 'export function setJoinEnds'],
      ['src/components/designer/PathNodes.tsx', 'export function setDeleteSegments'],
      ['src/components/designer/NodeEditBar.tsx', '>Delete segment</button>'],
    ],
    tests: ['tests/path-nodes.test.ts', 'tests-e2e/path-nodes.spec.ts'],
  },
  {
    id: 'provider-key-ui',
    what: 'Connected y Settings reutilizan ProviderRow para guardar claves, refrescar catálogos y mostrar errores.',
    sides: [
      ['src/components/shell/settings/ProvidersTab.tsx', 'export function ProviderRow'],
      ['src/components/shell/settings/ProvidersTab.tsx', '<ProviderRow key={p} id={p} />'],
      ['src/components/shell/ConnectedProviders.tsx', '<ProviderRow key={p} id={p} autoFocus />'],
    ],
    tests: ['tests/connected-providers.test.ts'],
  },
  {
    id: 'guided-asks',
    what: 'Guided pregunta antes de cada plan: el prompt lo dice y el runtime rechaza un plan sin preguntas.',
    sides: [
      ['src/engine/agent/systemPrompt.ts', 'Guided, one questions card before every plan'],
      ['src/engine/agent/proposePlanCall.ts', 'Guided mode: ask your questions first'],
      ['src/engine/agent/context.ts', "mode: guided (ask before each plan"],
    ],
    tests: ['tests/agent-mode.test.ts'],
  },
  {
    id: 'direct-guides',
    what: 'Direct no tiene tarjeta de ajustes: las guías de los modelos del compositor llegan con la petición.',
    sides: [
      ['src/engine/agent/systemPrompt.ts', "in Direct, the composer's model guides come with the request"],
      ['src/engine/agent/requestGuides.ts', 'In Direct there is no card'],
      ['src/engine/agent/requestGuides.ts', 'export function earlyModelGuide'],
    ],
    tests: ['tests/agent-direct-model.test.ts'],
  },
  {
    id: 'settings-policy',
    what: 'Qué pasos necesitan la tarjeta de ajustes: el texto para el agente y la puerta del runtime.',
    sides: [
      ['src/engine/procedure.ts', 'export const SETTINGS_POLICY'],
      ['src/engine/procedure.ts', 'export function planRequiresSettings'],
      ['src/engine/agent/proposePlanCall.ts', 'planRequiresSettings(workspace, kinds'],
    ],
    tests: ['tests/general-model-gate.test.ts', 'tests/agent-force.test.ts'],
  },
  {
    id: 'automation-policy',
    what: 'Cuándo se reutilizan ajustes sin preguntar (umbral de coste): el texto debe describir exactamente needsConfirmation.',
    sides: [
      ['src/engine/procedure.ts', 'export const AUTOMATION_POLICY'],
      ['src/engine/procedure.ts', 'export function needsConfirmation'],
      ['src/engine/procedure.ts', 'export const LOW_COST_USD = 0.5'],
    ],
    tests: ['tests/general-model.test.ts', 'tests/general-model-gate.test.ts'],
  },
  {
    id: 'no-forced-tool-choice',
    what: 'Decisión del usuario (2026-10-08): las palabras clave dirigen al agente con una señal en el mensaje; nunca se envía al proveedor un tool_choice con nombre.',
    sides: [
      ['src/engine/providers/llm.ts', "tool_choice: 'auto'"],
      ['src/engine/agent/force.ts', 'export function steerNote'],
    ],
    tests: ['tests/agent-force.test.ts'],
  },
  {
    id: 'ops-confirm-model',
    what: 'Decisión del usuario (ADR 0009, enmienda a 0007-9): una operación con modelo de imagen confirma su modelo (Auto una vez por sesión, Guided en cada petición; Direct usa el compositor).',
    sides: [
      ['src/engine/procedure.ts', 'An op step that runs on an image model (edit engine) needs the image kind confirmed'],
      ['src/engine/agent/proposePlanCall.ts', 'const kinds = v.data.steps.map'],
    ],
    tests: ['tests/agent-force.test.ts', 'tests/agent-fit-plan.test.ts'],
  },
  {
    id: 'cost-recheck',
    what: 'Un plan caro se muestra tras confirmar su tarjeta en la misma petición; el mensaje de coste nombra cada tipo una vez (la tarjeta admite 4 partes).',
    sides: [
      ['src/engine/agent/runtimeShared.ts', 'const confirmedNow'],
      ['src/engine/agent/runtimeShared.ts', 'costAskMessage([...new Set(settingKinds)]'],
      ['src/engine/agent/tools.ts', 'parts: z.array(settingsPartSchema).min(1).max(4)'],
    ],
    tests: ['tests/general-model-gate.test.ts'],
  },
  {
    id: 'spend-approval',
    what: 'Todo plan con coste mayor que cero o desconocido espera aprobación, también en Auto.',
    sides: [
      ['src/engine/pricing.ts', 'export function needsSpendCheck'],
      ['src/engine/agent/runtimeShared.ts', "style === 'auto' && !needsSpendCheck(preparedTotal ?? planTotal)"],
    ],
    tests: ['tests/engine.test.ts'],
  },
  {
    id: 'credit-recovery',
    what: 'El sustituto 402 elegido mientras corre el plan se envía por Retry. Regenerate tiene aprobación propia. En Nodos se comparte su bloqueo.',
    sides: [
      ['src/engine/credit.ts', 'const held = holdAttemptNode(g, nodes())'],
      ['src/engine/flow/locks.ts', 'export function holdAttemptNode'],
      ['src/engine/retryPartial.ts', 'export function planRetryEstimate'],
    ],
    tests: ['tests/credit-substitute.test.ts', 'tests/regenerate-node-lock.test.ts'],
  },
  {
    id: 'upscale-note',
    what: 'El aviso de upscale se calcula del factor que se ejecuta; si no llega a lo pedido, la tarjeta lo muestra sin plegar.',
    sides: [
      ['src/engine/agent/fit.ts', 'export function upscaleNote'],
      ['src/engine/agent/fit.ts', "step.op === 'upscale' ? upscaleNote("],
      ['src/components/chat/PlanCard.tsx', 'const shortOfRequest'],
      ['src/components/chat/PlanCard.tsx', "s.op === 'upscale' && s.params.factor"],
    ],
    tests: ['tests/agent-fit-plan.test.ts'],
  },
  {
    id: 'user-model-notes',
    what: 'Los cambios sobre un modelo elegido por el usuario («your … model») se ven siempre en la tarjeta y como aviso.',
    sides: [
      ['src/engine/planSteps/media.ts', 'your ${kind} model has no variant'],
      ['src/components/chat/PlanCard.tsx', 'const aboutUserModel'],
      ['src/engine/agent/runtimeShared.ts', '/\\byour [\\w-]+ model\\b/'],
    ],
    tests: ['tests/routing.test.ts'],
  },
  {
    id: 'reference-sheet-subject',
    what: 'Una hoja de referencia solo se rechaza si el lugar es su sujeto; la descripción de la operación dice lo mismo.',
    sides: [
      ['src/engine/agent/fit.ts', 'const SHEET_OF_PLACE'],
      ['src/engine/ops.ts', 'never a place'],
    ],
    tests: ['tests/agent-fit-plan.test.ts'],
  },
  {
    id: 'keyword-route',
    what: 'Las palabras clave señalan una operación y su encaje; la señal va antes del mensaje del usuario.',
    sides: [
      ['src/engine/agent/triggers.ts', 'export const OP_TRIGGERS'],
      ['src/engine/agent/force.ts', 'export function steerNote'],
      ['src/engine/agent/fit.ts', 'export function fitOp'],
      ['src/engine/agent/conversation.ts', 'const forced = steerNote(gate, confirmFirst)'],
    ],
    tests: ['tests/agent-force.test.ts', 'tests/agent-fit.test.ts'],
  },
  {
    id: 'ops-in-prompt',
    what: 'Las operaciones que conoce el agente salen del registro OPS, no de una segunda lista.',
    sides: [
      ['src/engine/ops.ts', 'export const OPS'],
      ['src/engine/procedure.ts', 'export const OP_LINES'],
      ['src/engine/agent/systemPrompt.ts', '${OP_LINES}'],
    ],
    tests: ['tests/agent-procedure.test.ts'],
  },
  {
    id: 'audio-defaults',
    what: 'Voz y efectos (2026-10-08): por defecto Gemini 3.8 Flash TTS para voz y ElevenLabs Sound Effects v2 para efectos, salvo que el usuario nombre o elija otro; el agente lo lee en el contrato del paso de audio.',
    sides: [
      ['src/engine/providers/nanogptAudio.ts', "export const SPEECH_MODELS = ['google/gemini-3.8-flash-tts'"],
      ['src/engine/procedure.ts', 'export const AUDIO_STEP'],
      ['src/engine/agent/systemPrompt.ts', '${AUDIO_STEP}'],
      ['docs/catalogo-voz-y-efectos.md', 'Gemini 3.8 Flash TTS'],
    ],
    tests: ['tests/nanogpt-speech.test.ts'],
  },
  {
    id: 'sandbox',
    what: 'El sandbox dev y producción usan .sandbox/data y el puerto 5183; preview conserva strictPort y las protecciones locales.',
    sides: [
      ['scripts/dev-sandbox.mjs', 'export const SANDBOX_PORT = 5183'],
      ['scripts/dev-sandbox.mjs', 'export function sandboxOptions('],
      ['scripts/dev-sandbox.mjs', 'export async function sandboxBuildDirectory('],
      ['scripts/dev-sandbox.d.mts', 'export function sandboxOptions('],
      ['src/main.tsx', "import.meta.env.VITE_OGS_SANDBOX === '1'"],
      ['src/lib/designerBenchFixtures.ts', 'export function sandboxBenchAllowed('],
      ['docs/depuracion.md', '## Banco de fluidez en producción'],
      ['scripts/check-safeguards.mjs', 'node scripts\\/dev-sandbox\\.mjs'],
    ],
    tests: ['tests/safeguards.test.ts', 'tests/designer-bench.test.ts'],
  },
  {
    id: 'store-local-only',
    what: 'El almacén /x/store solo responde al propio ordenador (también con --host); docs/seguridad.md lo afirma con su prueba.',
    sides: [
      ['server/local-store.js', "if (!isLoopback(req.socket?.remoteAddress)) return send(403, 'only from this computer')"],
      ['docs/seguridad.md', 'only from this computer'],
      ['README.md', 'the local store only responds to your own computer'],
      ['README.es.md', 'el almacén solo responde a tu propio ordenador'],
    ],
    tests: ['tests/store-server.test.ts'],
  },
  {
    id: 'automated-writes',
    what: 'El servidor rechaza escrituras automatizadas (cabecera X-OGS-Automated) fuera del sandbox.',
    sides: [['server/local-store.js', "req.headers['x-ogs-automated'] === '1' && !sandbox"]],
    tests: ['tests/automated-write.test.ts', 'tests/store-server.test.ts'],
  },
  {
    id: 'fx-plan',
    what: 'ADR 0011: el lienzo y la exportación SVG aplican las capas FX con el mismo plan (qué filtra cada capa y en qué orden).',
    sides: [
      ['src/engine/fx/plan.ts', 'export function fxPlan'],
      ['src/engine/design/render.ts', 'const steps = fxPlan(doc.layers, opts.hideLayerId)'],
      ['src/engine/design/export.ts', 'for (const step of fxPlan(doc.layers, undefined, keepHidden))'],
    ],
    tests: ['tests/fx-render.test.ts', 'tests/fx-svg.test.ts'],
  },
  {
    id: 'fx-svg-match',
    what: 'Los filtros SVG coinciden con ctx.filter: sRGB en cada <filter> y el radio de la sombra dividido entre dos (CSS drop-shadow).',
    sides: [
      ['src/engine/fx/svg.ts', 'color-interpolation-filters="sRGB"'],
      ['src/engine/fx/svg.ts', "numParam(op, 'blur') / 2"],
      ['src/engine/fx/canvas.ts', "case 'shadow': return `drop-shadow("],
    ],
    tests: ['tests/fx-svg.test.ts'],
  },
  {
    id: 'fx-commands',
    what: 'ADR 0011: el panel de capas y el agente cambian las capas FX con los mismos comandos (runFx), en un solo paso de deshacer.',
    sides: [
      ['src/engine/design/fx.ts', 'export function runFx'],
      ['src/components/designer/FxPanel.tsx', 'const r = runFx(sessionId, docId, commands)'],
      ['src/engine/agent/designerFx.ts', 'runFx(sessionId, doc.id, v.data.commands'],
      ['src/engine/agent/designerTools.ts', "name: 'designer_fx'"],
    ],
    tests: ['tests/fx-commands.test.ts', 'tests/fx-agent.test.ts'],
  },
  {
    id: 'fx-designer-route',
    what: 'En el Designer los filtros y efectos son capas FX: la guía lo dice y el runtime no dirige a la operación fx, que crea una imagen nueva.',
    sides: [
      ['src/engine/skills/app/designer.md', 'En el Designer no uses la operación fx'],
      ['src/engine/agent/conversation.ts', "workspace !== 'designer' || g.op !== 'fx'"],
    ],
    tests: ['tests/fx-agent.test.ts'],
  },
  {
    id: 'trace-store',
    what: 'ADR 0012: el registro de rendimiento escribe en /x/store/trace y el servidor lo añade a logs/trace-<id>.jsonl con las protecciones de escritura de la app.',
    sides: [
      ['src/lib/trace.ts', 'hostFetch(`/x/store/trace?id='],
      ['server/local-store.js', "if (path === '/trace' && req.method === 'POST')"],
    ],
    tests: ['tests/trace.test.ts'],
  },
  {
    id: 'trace-key',
    what: 'La tecla del registro de rendimiento: el manejador y la lista de atajos (Ajustes y README) dicen lo mismo.',
    sides: [
      ['src/components/shell/TraceControl.tsx', "e.altKey && !e.shiftKey && e.code === 'KeyP'"],
      ['src/engine/shortcuts.ts', "keys: 'Mod + Alt + P'"],
    ],
    tests: ['tests/readme-shortcuts.test.ts'],
  },
  {
    id: 'render-attribution',
    what: 'Cada paso FX lleva el renderId y origen de su compositor; el porcentaje del editor excluye todos los renders fuera de pantalla.',
    sides: [
      ['src/lib/renderTrace.ts', 'export function beginRender'],
      ['src/engine/design/render.ts', 'beginRender(opts.origin'],
      ['src/engine/fx/canvas.ts', '...c.trace'],
      ['src/engine/fx/op.ts', "beginRender('asset-fx'"],
      ['src/engine/design/fill.ts', "origin: 'fill'"],
      ['src/engine/design/swatches.ts', "origin: 'color-sample'"],
      ['src/engine/design/pixelSelection.ts', "origin: 'selection'"],
      ['src/engine/agent/canvasView.ts', "origin: 'agent-view'"],
      ['src/components/designer/DocumentPicker.tsx', "origin: 'thumbnail'"],
      ['src/engine/design/docThumb.ts', "origin: 'thumbnail'"],
      ['scripts/trace-report.mjs', 'function timeInFrame'],
      ['docs/depuracion.md', 'renderId'],
    ],
    tests: ['tests/fx-render.test.ts', 'tests/trace.test.ts'],
  },
  {
    id: 'trace-probes',
    what: 'El protocolo de medida (docs/depuracion.md#protocolo) solo cubre lo que tiene sondas: cada span, note o awaitFrame del código está en la tabla «Qué se mide hoy», y cada evento de la tabla tiene su sonda.',
    sides: [
      ['docs/depuracion.md', '## Qué se mide hoy'],
      ['docs/depuracion.md', '## Protocolo'],
      ['src/lib/trace.ts', 'export function span('],
      ['AGENTS.md', 'docs/depuracion.md#protocolo'],
    ],
    tests: ['tests/trace-domains.test.ts'],
  },
  {
    id: 'single-controls',
    what: 'ADR 0013: los ajustes del Designer usan un solo tipo de campo (InlineControls); ningún otro componente dibuja su propio deslizador o input de color.',
    sides: [
      ['src/components/designer/InlineControls.tsx', 'export function InlineSlider'],
      ['src/components/designer/InlineControls.tsx', 'export function InlineToggle'],
      ['src/styles/designer-connected.css', 'One field per setting (InlineControls.tsx)'],
    ],
    tests: ['tests/ui-single-slider.test.ts'],
  },
  {
    id: 'brush-one-engine',
    what: 'ADR 0013: el trazo en vivo, el trazo reconstruido y la vista previa de la brocha se dibujan con el mismo motor de punta (stampSegment).',
    sides: [
      ['src/engine/design/brushEngine.ts', 'export function stampSegment'],
      ['src/engine/design/rasterStrokeMask.ts', 'stampSegment(img'],
      ['src/engine/design/rasterLive.ts', 'stampTip(live, img, x, y, g, [a.x, a.y, b.x, b.y, width], density)'],
      ['src/engine/design/brushDabs.ts', 'return stampSegment(img, ox, oy,'],
      ['src/engine/design/rasterDraw.ts', 'rasterStrokeMask(stroke, tip)'],
      ['src/components/designer/BrushSettings.tsx', 'stampSegment(img, 0, 0, [ax, ay, bx, by, width], density, tip, rgb, last ??'],
    ],
    tests: ['tests/brush-engine.test.ts', 'tests/raster-stroke-mask.test.ts', 'tests/brush-dabs.test.ts'],
  },
  {
    id: 'raster-png-worker',
    what: 'La ruta worker PNG está disponible como experimento de paridad; el guardado de capas mantiene activo el encoder Canvas legado hasta demostrar paridad de píxeles. Cada escritura solo confirma la misma versión de píxeles que codificó, también cuando un trazo en vivo muta el lienzo en el sitio.',
    sides: [
      ['src/engine/design/raster.ts', "await blobDb.set(keyFor(layerId), await canvasToBlob(assembleFull(c), 'image/png'))"],
      ['src/engine/design/raster.ts', 'bufferVersion(layerId) === revision'],
      ['src/lib/canvasPngWorker.ts', 'export async function canvasToPngBlob'],
      ['src/lib/canvasPng.worker.ts', 'canvas.convertToBlob({ type: \'image/png\' })'],
      ['bench/engines/png-parity.ts', 'export async function runPngParity'],
      ['bench/engines/main.ts', "mode === 'png' ? runPngParity"],
    ],
    tests: ['tests/canvas-png-worker.test.ts', 'tests/raster-persist.test.ts'],
  },
  {
    id: 'fx-editor-cache',
    what: '2026-10-09: el editor reutiliza el resultado de una capa con FX mientras no cambie lo que lee (revisión de dibujo de la capa, versión de contenido de sus píxeles, sus FX, escala y fase fraccional de su caja; mover o desvanecer una capa raster no la invalida). Toda escritura de píxeles sube la versión de su lienzo, también el trazo en vivo; las exportaciones siempre calculan.',
    sides: [
      ['src/engine/design/render.ts', 'function contentKey('],
      ['src/engine/design/drawRevision.ts', 'export function drawRevision('],
      ['src/engine/design/raster.ts', 'export function bufferVersion('],
      ['src/engine/design/rasterLive.ts', 'export function paintLiveStroke(env: LiveBufferEnv'],
    ],
    tests: ['tests/fx-render.test.ts'],
  },
  {
    id: 'state-format-2',
    what: 'ADR 0014: formato 2, un registro global y uno por sesión; un cambio escribe solo las sesiones cambiadas. El disco publica el manifiesto (HEAD) al final; el formato 1 (state.json, ogs-app) no se escribe ni se borra: se copia íntegro antes de la primera escritura en formato 2.',
    sides: [
      ['server/store-v2.js', 'export function createStoreV2('],
      ['server/store-v2.d.ts', 'export function createStoreV2('],
      ['server/local-store.js', "import { createStoreV2 } from './store-v2.js';"],
      ['src/store/formatV2.ts', 'export function assembleText('],
      ['src/lib/idb.ts', 'const v2Store = createStore(V2_DB, V2_STORE);'],
      ['src/lib/disk.ts', 'setCommit(c: {'],
    ],
    tests: ['tests/store-v2.test.ts', 'tests/state-format-2.test.ts', 'tests/state-copies.test.ts', 'tests/store-server.test.ts'],
  },
  {
    id: 'cache-budget',
    what: 'Paso 4 (2026-10-13): las cachés del editor (FX de capa, FX below y máscaras de trazo) comparten un presupuesto en bytes; descarta primero lo menos usado y nunca el dibujo del usuario, que no es una entrada.',
    sides: [
      ['src/engine/design/cacheBudget.ts', 'export const editorCacheBudget'],
      ['src/engine/design/render.ts', 'editorCacheBudget.put(`fx:${id}`'],
      ['src/engine/design/belowFxCache.ts', 'editorCacheBudget.put(`below:${id}`'],
      ['src/engine/design/rasterStrokeMask.ts', 'editorCacheBudget.put(id, bytes'],
    ],
    tests: ['tests/cache-budget.test.ts', 'tests/raster-stroke-mask.test.ts', 'tests/fx-render.test.ts'],
  },
  {
    id: 'raster-dirty-retained',
    what: 'Una escritura raster localizada invalida su área efectiva y el margen de FX; cambios de geometría o FX usan cajas totales y el redibujado seguro.',
    sides: [
      ['src/engine/design/raster.ts', 'export function takeDirty('],
      ['src/engine/design/rasterDirty.ts', 'function rasterDirtyRect('],
      ['src/engine/design/rasterBounds.ts', 'export function rasterPaintedBox('],
      ['src/engine/design/retainedPage.ts', 'function changedArea('],
      ['src/engine/design/render.ts', 'function retainedLayerBox('],
      ['bench/engines/parity.ts', 'export function appendParityPaintStroke('],
    ],
    tests: ['tests/retained-page-plan.test.ts', 'tests/raster-pixel-box.test.ts', 'tests/raster-strokes.test.ts'],
  },
  {
    id: 'raster-history-tiles',
    what: 'El historial raster comparte mosaicos inmutables de 64×64 entre pasos y copia solo los mosaicos tocados al confirmar un trazo o una escritura local; undo y redo reconstruyen los mismos píxeles, y el presupuesto cuenta mosaicos únicos por sus dimensiones reales. beginEdit conserva su lienzo temporal completo para la base inmutable del trazo. El modo bench tiles compara RGB y alfa exactos en navegador.',
    sides: [
      ['src/engine/design/history.ts', 'export function bytesOfSnapshots'],
      ['src/engine/design/raster.ts', 'export function snapshotHistoryBuffers'],
      ['src/engine/design/rasterHistoryTiles.ts', 'export const RASTER_HISTORY_TILE_SIZE = 64;'],
      ['bench/engines/raster-history-tiles.ts', 'export async function runRasterHistoryTiles'],
      ['bench/engines/main.ts', "mode === 'tiles' ? runRasterHistoryTiles()"],
    ],
    tests: ['tests/history-bytes.test.ts', 'tests/raster-history-tiles.test.ts', 'tests/raster-limit.test.ts'],
  },
  {
    id: 'raster-editable-stroke-limit',
    what: 'Una capa raster editable se aplana en el mismo paso de deshacer al llegar al límite provisional de 64 trazos o 8192 segmentos; el buffer exacto que pintó Stage pasa a píxeles persistentes, y una capa antigua que ya alcanzó o superó la cuota pide confirmación antes de pintar. El bench limit compara RGB y alfa del aplanado, undo/redo y pintura posterior en modo píxel.',
    sides: [
      ['src/engine/types.ts', 'paintFlattened?: boolean;'],
      ['src/engine/design/rasterLimit.ts', 'export const DEFAULT_PAINT_STROKE_LIMIT = 64;'],
      ['src/components/designer/tools/paint.tsx', 'prepareStagePaint(current, erase, p)'],
      ['src/components/designer/StagePaintCommit.ts', 'shouldFlattenRasterPaint({ ...layer, paintStrokes: nextStrokes }'],
      ['src/components/designer/LayersModule.tsx', '<RasterLimitControls sessionId={sessionId}'],
      ['docs/raster-limit.md', '64 trazos o 8192 segmentos.'],
      ['bench/engines/raster-limit-parity.ts', 'export async function runRasterLimitParity'],
      ['bench/engines/main.ts', "mode === 'limit' ? runRasterLimitParity()"],
    ],
    tests: ['tests/raster-limit.test.ts'],
  },
  {
    id: 'retained-region-planner',
    what: 'El memo retenido mantiene pasos estables para capas ocultas y FX inactivos; la composición y exportación siguen usando fxPlan.',
    sides: [
      ['src/engine/design/retainedPlanner.ts', 'export function retainedPlannerSteps('],
      ['src/engine/fx/plan.ts', 'export function fxPlan('],
      ['src/engine/design/render.ts', 'function retainedFrame('],
    ],
    tests: ['tests/retained-page-planner.test.ts', 'tests/fx-svg.test.ts'],
  },
  ...webResearchContracts,
  colorManagement,
  externalCli,
];
