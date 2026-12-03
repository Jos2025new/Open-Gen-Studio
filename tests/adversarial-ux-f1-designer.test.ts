// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import './adversarial-ux-f1-helpers';
import { newSession, setUi, useStore } from '../src/store/store';
import * as A from '../src/engine/design/actions';
import { setLayerPicks } from '../src/engine/design/selection';
import { setObjectPick } from '../src/engine/design/objectSelection';
import { CropOverlay } from '../src/components/designer/CropOverlay';
import { ContextualActionStrip } from '../src/components/designer/ContextualActionStrip';
import { MobileBottomSheet } from '../src/components/designer/MobileBottomSheet';
import { createTouchGestureTracker } from '../src/components/designer/touchGestures';
import { VideoDirectorBar } from '../src/components/composer/VideoDirectorBar';
import { applyCameraMove, detectCameraMove } from '../src/components/composer/videoDirector';

describe('UX-F1 designer regressions', () => {
    it('BUG-12 [HIGH]: touchGestures.ts permanently locks out all single-finger touch painting forever if a stylus (`pen`) loses focus / leaves window without pointerup or pointercancel!', () => {
      const tracker = createTouchGestureTracker();

      // Stylus touches down at t = 1000ms
      tracker.onDown({ pointerId: 1, pointerType: 'pen', clientX: 100, clientY: 100, timeStamp: 1000 }, false);
      expect(tracker.shouldRejectTouchPaint('touch', 1100)).toBe(true);

      // User switches windows (Alt+Tab) or OS steals capture without firing pointerup/pointercancel on the canvas.
      // 10 minutes later (t = 600_000ms), the user tries to paint with their finger (`touch`):
      // Even a touch pointerDown + pointerUp does NOT clear `penActive`!
      tracker.onDown({ pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 200, timeStamp: 600_000 }, false);
      const rejectedAfterTenMinutes = tracker.shouldRejectTouchPaint('touch', 600_000);
      tracker.onUp({ pointerId: 2, pointerType: 'touch', clientX: 200, clientY: 200, timeStamp: 600_050 }, false);

      // Expected: after 10 minutes without any pen movement/events, palm rejection MUST expire so touch is not bricked forever!
      // Actual: `if (penActive) return true;` ignores `now - lastPenTime` completely — touch painting is bricked for the entire session!
      expect(rejectedAfterTenMinutes).toBe(false);
    });

    it('BUG-13 [MEDIUM]: touchGestures.ts bricks 2-finger Undo and 3-finger Redo permanently if ONE touch pointer is lost without pointerup/pointercancel', () => {
      const tracker = createTouchGestureTracker();

      // Ghost touch pointerId=10 goes down at t=1000 and is never released (e.g., browser gesture interception / iframe / modal)
      tracker.onDown({ pointerId: 10, pointerType: 'touch', clientX: 50, clientY: 50, timeStamp: 1000 }, false);
      expect(tracker.touchCount()).toBe(1);

      // 30 seconds later (t=31_000), user performs a clean 2-finger tap (pointerIds 20 & 21)
      tracker.onDown({ pointerId: 20, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 31_000 }, false);
      tracker.onDown({ pointerId: 21, pointerType: 'touch', clientX: 140, clientY: 100, timeStamp: 31_010 }, false);
      const res1 = tracker.onUp({ pointerId: 20, pointerType: 'touch', clientX: 100, clientY: 100, timeStamp: 31_080 }, false);
      const res2 = tracker.onUp({ pointerId: 21, pointerType: 'touch', clientX: 140, clientY: 100, timeStamp: 31_090 }, false);

      // Because stale pointerId=10 from 30s ago was never evicted by staleness timeout:
      // 1) touchCount() became 3 during the 2-finger tap!
      // 2) Stage.tsx line 78 `touchCount() >= 2` blocked ALL single-finger touch interactions too!
      // 3) activeTouches.size is still 1 on pointerUp, so neither 'undo' nor 'redo' ever fires!
      expect(res1 ?? res2).toBe('undo');
    });

    it('BUG-14 [MEDIUM]: videoDirector detectCameraMove & applyCameraMove fail when prompt has multiple [Camera: ...] tags or user-typed camera shorthand `[Camera: Dolly in]` vs `[Camera: Orbit]`', () => {
      // Suppose prompt starts with two camera tags (e.g. pasted prompt or agent edit):
      // "Cyberpunk alley [Camera: Orbit] neon rain [Camera: Dolly in]"
      const dirtyPrompt = 'Cyberpunk alley [Camera: Orbit] neon rain [Camera: Dolly in]';
      const active = detectCameraMove(dirtyPrompt);
      expect(active).toBe('orbit'); // First tag matched

      // User clicks "Dolly in" chip expecting to apply Dolly in, OR clicks "Orbit" to toggle off:
      // Look at applyCameraMove: `stripped = prompt.replace(/\s*\[Camera:\s*[^\]]+\]/gi, '').trim()`
      //Wait: what if `[Camera: Dolly in]` is followed by newline `\nSecond paragraph`?
      const multiline = '[Camera: Dolly in]\nA cinematic portrait of a runner\nAt sunset';
      const switched = applyCameraMove(multiline, 'pan');
      expect(switched).toContain('[Camera: Steady horizontal camera pan]');
      // `\s*` eats the `\n` or leaves leading/trailing whitespace issues, and puts tag at the very end.
      // Even worse: what if user wrote `[Camera: custom zoom]` (unrecognized preset) and clicks `Dolly in`, then clicks `Dolly in` to revert?
      const userCustom = 'Hero shot [Camera: custom crash zoom]';
      expect(detectCameraMove(userCustom)).toBeNull();
      // Clicking 'dolly-in' DESTROYS the user's `[Camera: custom crash zoom]` despite docstring claiming:
      // "without overwriting or disturbing the user's own text"!
      const afterPreset = applyCameraMove(userCustom, 'dolly-in');
      const afterToggleOff = applyCameraMove(afterPreset, 'dolly-in');
      expect(afterToggleOff).toContain('[Camera: custom crash zoom]');
    });

    it('BUG-15 [HIGH]: VideoDirectorBar allows picking the SAME image asset as both First frame and Last frame, AND setFirstFrame reorders non-image attachments (audio/video) behind the image', () => {
      const sid = newSession();
      useStore.setState((st) => ({
        assets: {
          ...st.assets,
          aud_track: { id: 'aud_track', kind: 'audio', mime: 'audio/wav', width: 0, height: 0, duration: 5, origin: 'upload', stored: true, favorite: false, createdAt: 100, name: 'beat.wav', sessionId: sid },
          img_a: { id: 'img_a', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 200, name: 'a.png', sessionId: sid },
          img_b: { id: 'img_b', kind: 'image', mime: 'image/png', width: 512, height: 512, origin: 'upload', stored: true, favorite: false, createdAt: 300, name: 'b.png', sessionId: sid },
        },
        composer: {
          ...st.composer,
          mode: 'video',
          text: '',
          attachments: ['img_a', 'img_b'],
          videoLastFrame: null,
          video: { ...st.composer.video, modelRef: 'fal::refs-only-video' },
        },
        catalog: {
          ...st.catalog,
          models: {
            ...st.catalog.models,
            'fal::refs-only-video': {
              ref: 'fal::refs-only-video',
              provider: 'fal',
              id: 'refs-only-video',
              name: 'Refs Video',
              kind: 'video',
              acceptsText: true,
              acceptsImage: true,
              tags: [],
            },
          },
          schemas: {
            ...st.catalog.schemas,
            // Model has firstFrame + images, with frameRules: { refsWithFirst: false }!
            'fal::refs-only-video': {
              ref: 'fal::refs-only-video',
              params: [],
              slots: {
                prompt: 'prompt',
                firstFrame: { key: 'first_frame', format: 'data-url' },
                lastFrame: { key: 'last_frame', format: 'data-url' },
                images: { key: 'image_urls', max: 4, min: 0, multiple: true, format: 'data-url' },
                frameRules: { refsWithFirst: false },
              },
              source: 'catalog',
            },
          },
        },
      }));

      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      try {
        act(() => {
          root.render(createElement(VideoDirectorBar));
        });
        // With 2 images attached (`['img_a', 'img_b']`) and `refsWithFirst: false`,
        // primaryVideoImageRole returns label = "Reference image".
        // Now user clicks "Clear Reference image" (`clearFirstFrame`):
        // VideoDirectorBar removes ONLY `img_a`, silently flipping the remaining `img_b` from "Reference image" into "First frame"!
        const clearBtn = host.querySelector<HTMLButtonElement>('[aria-label="Clear Reference image"]')!;
        expect(clearBtn).toBeTruthy();
        act(() => {
          clearBtn.click();
        });
        // A selected image cannot occupy both frame slots.
        useStore.setState((st) => ({ composer: { ...st.composer, attachments: ['img_a', 'img_b'], videoLastFrame: null } }));
        act(() => root.render(createElement(VideoDirectorBar)));
        act(() => host.querySelectorAll<HTMLButtonElement>('.vd-slot-btn')[1].click());
        act(() => document.querySelector<HTMLButtonElement>('[aria-label="a.png"]')!.click());
        expect(useStore.getState().composer.videoLastFrame).toBeNull();

        // Replacing the first frame keeps the audio attachment in its original slot.
        useStore.setState((st) => ({ composer: { ...st.composer, attachments: ['aud_track', 'img_a', 'img_b'], videoLastFrame: null } }));
        act(() => root.render(createElement(VideoDirectorBar)));
        act(() => host.querySelectorAll<HTMLButtonElement>('.vd-slot-btn')[0].click());
        act(() => document.querySelector<HTMLButtonElement>('[aria-label="b.png"]')!.click());
        expect(useStore.getState().composer.attachments).toEqual(['aud_track', 'img_b']);

        // Moving the current Last frame into First clears the duplicate Last slot.
        useStore.setState((st) => ({ composer: { ...st.composer, attachments: ['img_a', 'img_b'], videoLastFrame: 'img_b' } }));
        act(() => root.render(createElement(VideoDirectorBar)));
        act(() => host.querySelectorAll<HTMLButtonElement>('.vd-slot-btn')[0].click());
        act(() => document.querySelector<HTMLButtonElement>('[aria-label="b.png"]')!.click());
        expect(useStore.getState().composer.attachments[0]).toBe('img_b');
        expect(useStore.getState().composer.videoLastFrame).toBeNull();

        // Also check: what if model has NO images/mixedRefs (`slots: { firstFrame: ..., frameRules: { refsWithFirst: false } }`)
        // and user attaches 2 images? Let's test `primaryVideoImageRole`!
        useStore.setState((st) => ({
          composer: { ...st.composer, attachments: ['img_a', 'img_b'] },
          catalog: {
            ...st.catalog,
            schemas: {
              ...st.catalog.schemas,
              'fal::refs-only-video': {
                ref: 'fal::refs-only-video',
                params: [],
                slots: {
                  prompt: 'prompt',
                  firstFrame: { key: 'first_frame', format: 'data-url' },
                  lastFrame: { key: 'last_frame', format: 'data-url' },
                  frameRules: { refsWithFirst: false },
                },
                source: 'catalog',
              },
            },
          },
        }));
        act(() => {
          root.render(createElement(VideoDirectorBar));
        });
        // Look at videoDirector.ts:31-53!
        // When `slots` has `firstFrame` (true), `refsWithFirst: false`, `hasExtraImageRefs: true` (2 images), AND `slots.images` is undefined:
        // Line 31: `if (slots.firstFrame && !(false && true))` -> FALSE!
        // Line 38: `if (slots.images || slots.mixedRefs)` -> FALSE!
        // Line 48: FALLS THROUGH TO `{ role: 'none', disabled: true, tip: 'This model does not accept input images' }`!
        // The slot disables itself and claims "This model does not accept input images" on an Image-to-Video model just because 2 images are attached, trapping the user from clearing/changing the slot!
        const firstSlotBtn = host.querySelector<HTMLButtonElement>('.vd-slot-btn')!;
        expect(firstSlotBtn.disabled).toBe(false);
        expect(firstSlotBtn.getAttribute('title')).not.toBe('This model does not accept input images');
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });

    it('BUG-16 [MEDIUM]: ContextualActionStrip renders active toolbar and allows mutating a HIDDEN layer (`visible: false`) when activeLayer is hidden, AND switches persona via "Edit photo" without normalizing incompatible vector tool or resetting Before/After!', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'HiddenCtx', width: 800, height: 600 });
      const textId = A.addTextLayer(sid, doc.id, 'Secret', { x: 100, y: 100, width: 200 }, {})!;
      // Hide the active text layer!
      A.patchLayer(sid, doc.id, textId, { visible: false });
      A.setActiveLayer(sid, doc.id, textId);
      setUi({ tool: 'move', selectMode: 'objects', designerPersona: 'design', designerBeforeAfter: true });

      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      try {
        // Suppose tBox is passed (e.g. from another multi-selected layer or stale box) while active layer is hidden:
        // ContextualActionStrip line 118: `const selectedText = !isMulti && active?.type === 'text' && !active.locked ? active : null;`
        // Notice `!active.visible` is NEVER checked in ContextualActionStrip (nor in `usePickedShape` at ShapeLookFields.tsx:53)!
        await act(async () => {
          root.render(
            createElement(ContextualActionStrip, {
              sessionId: sid,
              doc: A.getDoc(sid, doc.id)!,
              view: { x: 0, y: 0, zoom: 1 },
              size: { w: 1000, h: 700 },
              tBox: { x: 100, y: 100, w: 200, h: 50 },
              dragging: false,
            }),
          );
        });
        expect(host.querySelector('.contextual-action-strip')).toBeNull();
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });

    it('BUG-17 [MEDIUM]: ContextualActionStrip shows WRONG single-layer Text/Raster controls when 2 layers are multi-selected in Objects mode (`isMulti` miscomputed vs `tBox` targets)', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'MultiMismatch', width: 800, height: 600 });
      const text1 = A.addTextLayer(sid, doc.id, 'Title', { x: 100, y: 100, width: 200 }, {})!;
      const vec1 = A.addVectorLayer(sid, doc.id, [
        { type: 'line', radius: 0, x: 100, y: 300, w: 200, h: 0, fill: null, stroke: '#ff0000', strokeWidth: 4 },
      ])!;

      // Pick the vector shape in Objects mode while `text1` is activeLayer? No:
      // Pick 1 vector shape on vec1 AND 1 raster stroke/object? Or pick 2 layers via Ctrl-click in Layers panel (`setLayerPicks`) while `selectMode === 'objects'` and `objectPick` has 1 shape on vec1 while `text1` is activeLayer!
      // Look at ContextualActionStrip lines 114-120:
      // When `text1` is `activeLayer`, AND `setObjectPick(doc.id, vec1, ['sh_line'])` is selected (1 shape picked on vec1, while text1 is activeLayer!):
      // Stage's `xformTargets` (stageState.ts:112) returns `objs` (`vec1:sh_line`), so `tBox` is around `sh_line`!
      // YET ContextualActionStrip line 118 checks `selectedText = !isMulti && active?.type === 'text' && !active.locked ? active : null` BEFORE `selectedVector`!
      // So the strip floats over `sh_line` (`tBox`), yet renders Font/Weight/Size controls for `text1` instead of `sh_line`'s stroke controls!
      A.setActiveLayer(sid, doc.id, text1);
      const selectedVector = A.getDoc(sid, doc.id)!.layers.find((layer) => layer.id === vec1);
      if (selectedVector?.type !== 'vector') throw new Error('expected vector');
      const selectedShape = selectedVector.shapes[0];
      if (!selectedShape) throw new Error('expected vector shape');
      setObjectPick(doc.id, { layerId: vec1, ids: [selectedShape.id] });
      setLayerPicks(doc.id, [vec1]);
      setUi({ tool: 'move', selectMode: 'objects' });

      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      try {
        await act(async () => {
          root.render(
            createElement(ContextualActionStrip, {
              sessionId: sid,
              doc: A.getDoc(sid, doc.id)!,
              view: { x: 0, y: 0, zoom: 1 },
              size: { w: 1000, h: 700 },
              tBox: { x: 100, y: 300, w: 200, h: 0 }, // 0-height horizontal line!
              dragging: false,
            }),
          );
        });
        const strip = host.querySelector('.contextual-action-strip')!;
        expect(strip).toBeTruthy();
        // `sh_line` is the picked object in Objects mode, NOT `text1`!
        expect(strip.textContent).not.toContain('Font');
        expect(strip.textContent).toContain('Edit nodes');

        // Also when 2 layers (text1 + vec1) are multi-selected via layerSelection in Objects mode (no single shape pick):
        // isMulti must be true and must NOT render single-layer Text controls ("Font").
        setObjectPick(doc.id, null);
        setLayerPicks(doc.id, [text1, vec1]);
        await act(async () => {
          root.render(
            createElement(ContextualActionStrip, {
              sessionId: sid,
              doc: A.getDoc(sid, doc.id)!,
              view: { x: 0, y: 0, zoom: 1 },
              size: { w: 1000, h: 700 },
              tBox: { x: 100, y: 100, w: 200, h: 200 },
              dragging: false,
            }),
          );
        });
        const multiStrip = host.querySelector('.contextual-action-strip')!;
        expect(multiStrip).toBeTruthy();
        expect(multiStrip.textContent).not.toContain('Font');
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });

    it('uses multi-object controls when two vector shapes are picked while a text layer stays active', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'MultiObjectControls', width: 800, height: 600 });
      const textId = A.addTextLayer(sid, doc.id, 'Title', { x: 100, y: 100, width: 200 }, {})!;
      const vectorId = A.addVectorLayer(sid, doc.id, [
        { type: 'line', radius: 0, x: 100, y: 300, w: 80, h: 0, fill: null, stroke: '#ff0000', strokeWidth: 4 },
        { type: 'line', radius: 0, x: 200, y: 300, w: 80, h: 0, fill: null, stroke: '#00ff00', strokeWidth: 4 },
      ])!;
      A.setActiveLayer(sid, doc.id, textId);
      const currentVector = A.getDoc(sid, doc.id)!.layers.find((layer) => layer.id === vectorId);
      if (currentVector?.type !== 'vector') throw new Error('expected vector');
      expect(currentVector.shapes).toHaveLength(2);
      setObjectPick(doc.id, { layerId: vectorId, ids: currentVector.shapes.map((shape) => shape.id) });
      setLayerPicks(doc.id, [vectorId]);
      setUi({ tool: 'move', selectMode: 'objects' });
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      try {
        await act(async () => root.render(createElement(ContextualActionStrip, {
          sessionId: sid,
          doc: A.getDoc(sid, doc.id)!,
          view: { x: 0, y: 0, zoom: 1 },
          size: { w: 1000, h: 700 },
          tBox: { x: 100, y: 300, w: 180, h: 0 },
          dragging: false,
        })));
        const strip = host.querySelector('.contextual-action-strip')!;
        expect(strip).toBeTruthy();
        expect(strip.textContent).not.toContain('Font');
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });

    it('BUG-18 [MEDIUM]: CropOverlay visual frame lies about position & aspect ratio when camera is rotated/flipped (renders unrotated CSS box at raw view.x + rect.x * view.zoom inside rotated .stage-viewport, AND enforces min 16px screen floor when zoomed out)', async () => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'CropZoomOut', width: 100, height: 100 });
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      try {
        // Zoomed out to 0.05 (5%): a 100x100 document is 5px x 5px on screen!
        await act(async () => {
          root.render(
            createElement(CropOverlay, {
              sessionId: sid,
              doc,
              view: { x: 200, y: 200, zoom: 0.05, rotate: 0, flipX: false, flipY: false },
            }),
          );
        });
        const frame = host.querySelector<HTMLElement>('.crop-frame')!;
        // Document on screen is 5px wide (`100 * 0.05 = 5px`), yet CropOverlay lines 230-231 clamp `Math.max(16, rect.width * view.zoom)`!
        // So the crop frame renders 16px x 16px (320% larger than the entire document!), visually lying about what is being cropped!
        expect(frame.style.width).toBe('5px');
        expect(frame.style.height).toBe('5px');
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });

    it.each([
      { rotate: 90, flipX: false, flipY: false },
      { rotate: 0, flipX: true, flipY: false },
      { rotate: 0, flipX: false, flipY: true },
    ])('keeps a zoomed-out crop frame tied to document size under camera transform %o', async (camera) => {
      const sid = newSession();
      const doc = A.newBlankDoc(sid, { label: 'CropCamera', width: 100, height: 100 });
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      try {
        await act(async () => root.render(createElement(CropOverlay, {
          sessionId: sid,
          doc,
          view: { x: 200, y: 200, zoom: 0.05, ...camera },
        })));
        const frame = host.querySelector<HTMLElement>('.crop-frame')!;
        expect(frame.style.width).toBe('5px');
        expect(frame.style.height).toBe('5px');
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });

    it('BUG-19 [LOW]: MobileBottomSheet Escape listener closes the sheet even when an inner Popover / input handled Escape unless defaultPrevented, AND steals Escape in bubble phase alongside Designer shortcuts', () => {
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      try {
        let openState = true;
        act(() => {
          root.render(
            createElement(MobileBottomSheet, {
              open: openState,
              onOpenChange: (next) => { openState = next; },
              // Pass an unsupported module id (e.g. 'transform' or 'ai' opened from ContextualActionStrip "Remove BG" / "Page & crop" on mobile <= 768px!)
              activeModule: 'ai',
              renderModule: (id) => createElement('div', { 'data-mod': id }, id),
            }),
          );
        });
        // On mobile (<= 768px), clicking "Remove BG" (`openPanel('ai', 'remove_bg')`) or "Page & crop" (`openPanel('transform')`)
        // in ContextualActionStrip dispatches `ogs:designer-panel` with detail `'ai'` or `'transform'`.
        // Look at LayersPanel.tsx:699:
        // `if (window.innerWidth <= 768 && MOBILE_SHEET_MODULES.includes(detail))` -> FALSE for 'ai', 'transform', 'color', 'tool'!
        // And MobileBottomSheet line 56:
        // `const activeModule = MOBILE_SHEET_MODULES.includes(rawModule) ? rawModule : 'layers'` -> silently falls back to 'layers', making AI Ops, Color, and Page & Crop 100% unreachable on mobile!
        expect(host.querySelector('[data-mod]')?.getAttribute('data-mod')).toBe('ai');
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });

    it('keeps the mobile sheet open when a nested editor consumes Escape, then closes on an unhandled Escape', () => {
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      try {
        let openState = true;
        act(() => root.render(createElement(MobileBottomSheet, {
          open: true,
          onOpenChange: (next) => { openState = next; },
          activeModule: 'transform',
          renderModule: () => createElement('input', { 'aria-label': 'Crop width' }),
        })));
        const editor = host.querySelector<HTMLInputElement>('[aria-label="Crop width"]')!;
        editor.addEventListener('keydown', (event) => event.preventDefault());
        act(() => editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
        expect(openState).toBe(true);
        act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })));
        expect(openState).toBe(false);
      } finally {
        act(() => root.unmount());
        host.remove();
      }
    });
});
