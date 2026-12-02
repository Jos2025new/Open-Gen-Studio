import { Contrast, Crop } from '../ui/icons';
import type { DesignTool } from '../../engine/design/rules';
import { openAssetInDesigner } from '../../engine/design/actions';
import { setUi, useStore } from '../../store/store';

export type DesignerPersona = 'design' | 'photo';

/** Tools shown in Photo persona: focused raster/photo editing without vector clutter. */
export const PHOTO_TOOLS: ReadonlySet<DesignTool> = new Set<DesignTool>([
  'move',
  'select',
  'brush',
  'eraser',
  'eyedropper',
  'zoom',
  'hand',
]);

export function focusDesignerPanelModule(moduleId: 'props' | 'fx'): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ogs:panel-focus-module', { detail: moduleId }));
  }
}

export function switchDesignerPersona(next: DesignerPersona): void {
  const ui = useStore.getState().ui;
  if (next === 'photo') {
    const nextTool = PHOTO_TOOLS.has(ui.tool) ? ui.tool : 'move';
    setUi({
      designerPersona: 'photo',
      designerBeforeAfter: false,
      tool: nextTool,
    });
    focusDesignerPanelModule('props');
  } else {
    setUi({
      designerPersona: 'design',
      designerBeforeAfter: false,
      designerCropActive: false,
    });
  }
}

/** Direct bridge from Lightbox / Library / Studio image assets into Designer Photo mode. */
export async function openAssetInPhotoMode(sessionId: string, assetId: string): Promise<void> {
  await openAssetInDesigner(sessionId, assetId);
  const st = useStore.getState();
  if (st.ui.workspace === 'designer') {
    switchDesignerPersona('photo');
  }
}

export function DesignerPersonaBar({ hasDoc }: { hasDoc: boolean }) {
  const persona: DesignerPersona = useStore((s) => s.ui.designerPersona ?? 'design');
  const simpleMode = useStore((s) => Boolean(s.ui.designerSimpleMode));
  const beforeAfter = useStore((s) => Boolean(s.ui.designerBeforeAfter));
  const cropActive = useStore((s) => Boolean(s.ui.designerCropActive));

  return (
    <div className="designer-persona-bar" role="toolbar" aria-label="Designer mode controls">
      <div className="persona-seg" role="group" aria-label="Designer persona">
        <button
          type="button"
          className={`persona-seg-btn ${persona === 'design' ? 'is-on' : ''}`}
          aria-pressed={persona === 'design'}
          onClick={() => switchDesignerPersona('design')}
        >
          Design
        </button>
        <button
          type="button"
          className={`persona-seg-btn ${persona === 'photo' ? 'is-on' : ''}`}
          aria-pressed={persona === 'photo'}
          onClick={() => switchDesignerPersona('photo')}
        >
          Photo
        </button>
      </div>

      <div className="persona-seg" role="group" aria-label="Workspace density">
        <button
          type="button"
          className={`persona-seg-btn ${simpleMode ? 'is-on' : ''}`}
          aria-pressed={simpleMode}
          onClick={() => setUi({ designerSimpleMode: true })}
        >
          Simple
        </button>
        <button
          type="button"
          className={`persona-seg-btn ${!simpleMode ? 'is-on' : ''}`}
          aria-pressed={!simpleMode}
          onClick={() => setUi({ designerSimpleMode: false })}
        >
          Studio
        </button>
      </div>

      {hasDoc && persona === 'photo' && (
        <div className="persona-photo-actions" role="group" aria-label="Photo quick actions">
          <button
            type="button"
            className={`persona-pill-btn ${cropActive ? 'is-on' : ''}`}
            aria-pressed={cropActive}
            data-tip="Crop canvas"
            onClick={() => setUi({ designerCropActive: !cropActive, designerBeforeAfter: false })}
          >
            <Crop size={14} strokeWidth={1.75} />
            <span>Crop</span>
          </button>
          <button
            type="button"
            className={`persona-pill-btn ${beforeAfter ? 'is-on' : ''}`}
            aria-pressed={beforeAfter}
            data-tip="Before / After (\\)"
            onClick={() => setUi({ designerBeforeAfter: !beforeAfter })}
          >
            <Contrast size={14} strokeWidth={1.75} />
            <span>Before / After</span>
          </button>
        </div>
      )}
    </div>
  );
}
