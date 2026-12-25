/*
 * Adversarial A3: the embedded infinite pasteboard must paint off-page content in linear precision too.
 * Sandbox only: with dev-sandbox on port 5183, pipe this file to `agent-browser eval --stdin`.
 */
(async () => {
  if (location.origin !== 'http://localhost:5183') throw new Error('Sandbox only: expected http://localhost:5183');
  const S = await import('/src/store/store.ts');
  const A = await import('/src/engine/design/actions.ts');
  const D = await import('/src/engine/design/doc.ts');
  const B = await import('/src/lib/studioBoard.ts');
  const V = await import('/src/components/designer/stageViewBus.ts');
  const P = await import('/src/engine/design/precisionCompositionStage.ts');
  const wait = async (fn, label, timeout = 15000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      const value = fn();
      if (value) return value;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`Timed out: ${label}`);
  };
  const pixels = () => {
    const canvas = document.querySelector('.studio-designer canvas.stage-canvas');
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error('Embedded stage canvas not found');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Stage has no 2D context');
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    let red = 0, green = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 200) continue;
      if (data[i] > 200 && data[i + 1] < 60 && data[i + 2] < 60) red++;
      if (data[i] < 60 && data[i + 1] > 160 && data[i + 2] < 60) green++;
    }
    return { red, green };
  };
  const run = async (precision) => {
    const session = S.createSession(`a3-${precision}-${Date.now()}`);
    S.useStore.setState((state) => ({
      activeSessionId: session.id,
      sessions: { ...state.sessions, [session.id]: session },
    }));
    S.setUi({ workspace: 'chat', home: false, space: null, omni: false, tool: 'move' });
    const doc = A.newBlankDoc(session.id, { label: `A3-${precision}`, width: 100, height: 100, background: '#ffffff' });
    const layer = D.newVectorLayer('Inside and outside', [
      { id: 'inside', type: 'rect', x: 10, y: 10, w: 40, h: 40, fill: '#00ff00', stroke: null, strokeWidth: 0, radius: 0 },
      { id: 'outside', type: 'rect', x: 150, y: 10, w: 40, h: 40, fill: '#ff0000', stroke: null, strokeWidth: 0, radius: 0 },
    ]);
    S.setDoc(session.id, doc.id, (current) => ({
      ...current,
      color: { ...current.color, precision },
      layers: [layer],
      activeLayerId: layer.id,
    }));
    B.setStudioBoard({ open: true, view: 'designer', width: 600 });
    await wait(() => document.querySelector('.studio-designer canvas.stage-canvas'), 'embedded stage');
    V.dispatchStageCommand({ kind: 'setZoom', zoom: 1 });
    await wait(() => V.getStageViewSnapshot().docId === doc.id && V.getStageViewSnapshot().view.zoom === 1, 'stage view');
    let backend = 'canvas2d';
    if (precision === '8-bit') {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    } else {
      backend = await wait(() => {
        const info = P.precisionRenderInfo(doc.id);
        return info && info.backend !== 'canvas2d' ? info.backend : null;
      }, 'linear precision frame');
    }
    const counts = pixels();
    return { precision, backend, ...counts };
  };
  const control = await run('8-bit');
  const linear = await run('16-bit');
  const result = { control, linear, pass: control.red > 0 && control.green > 0 && linear.red > 0 && linear.green > 0 };
  if (!result.pass) throw new Error(`A3 failed: ${JSON.stringify(result)}`);
  return result;
})()
