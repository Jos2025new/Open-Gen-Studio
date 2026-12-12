import { chromium, expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setup } from './shapeHelpers';

/*
 * Vector scale workload on the sandbox only (`npm run dev:sandbox`, port 5183). Phases follow a public Illustrator vs
 * VectorCraft test: N closed Bézier objects with fill and stroke, injected by script (same fixture before and after a
 * change). Per phase: first paint, then a real mouse drag of ONE object, measured in the page (rAF gaps, long animation
 * frames, retained-page plans), and a pixel check that the retained page equals a full composition after the drag.
 * Run: VECTOR_PERF_LABEL=before npx playwright test tests-e2e/vector-scale-performance.spec.ts --headed
 * VECTOR_PERF_PHASES=1,2,3 (default) picks phases. Results: /tmp/ogs-vector-scale/<label>.json
 */
test.use({ actionTimeout: 30_000, viewport: { width: 1500, height: 940 }, launchOptions: { executablePath: chromium.executablePath() } });
test.setTimeout(900_000);
const label = process.env.VECTOR_PERF_LABEL ?? 'vector-scale';
const dir = '/tmp/ogs-vector-scale';
mkdirSync(dir, { recursive: true });
const PHASES: Record<string, { objects: number; nodes: number }> = {
  1: { objects: 5000, nodes: 10 }, 2: { objects: 5000, nodes: 40 }, 3: { objects: 10000, nodes: 50 }, 4: { objects: 20000, nodes: 50 }, 5: { objects: 40000, nodes: 50 },
};
const chosen = (process.env.VECTOR_PERF_PHASES ?? '1,2,3').split(',').map((s) => s.trim()).filter((s) => PHASES[s]);

const twoFrames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

test('vector scale: first paint and one-object drag per phase, pixel-exact against a full composition', async ({ page }) => {
  const log = (m: string) => console.log(`[vs ${new Date().toISOString().slice(11, 19)}] ${m}`);
  log('setup');
  const errors = await setup(page);
  log(`setup done; page errors: ${JSON.stringify(errors).slice(0, 600)}`);
  log(`doc: ${await page.evaluate(async () => { const S = await import('/src/store/store.ts' as string), A = await import('/src/engine/design/actions.ts' as string); const sid = S.useStore.getState().activeSessionId; return JSON.stringify({ sid, doc: A.activeDoc(sid)?.id ?? null, ws: S.useStore.getState().ui.workspace }); })}`);
  const cases: unknown[] = [];
  // VECTOR_PERF_TRACE=0 measures as a user works (no trace recording); the stage path must not depend on it.
  const traced = process.env.VECTOR_PERF_TRACE !== '0';
  const traceId = traced ? await page.evaluate((label) => (window as any).__OGS_TRACE__.start(label, { domains: ['render', 'designer', 'history', 'browser', 'memory'] }), label) : null;
  const mark = (t: string) => (traced ? page.evaluate((t) => (window as any).__OGS_TRACE__.mark(t), t) : Promise.resolve());
  for (const phase of chosen) {
    const { objects, nodes } = PHASES[phase];
    // Inject the scene: one vector layer on a 1920×1080 page, objects on a grid, touching neighbours.
    const fixture = await page.evaluate(async ({ objects, nodes }) => {
      const S = await import('/src/store/store.ts' as string), A = await import('/src/engine/design/actions.ts' as string);
      const D = await import('/src/engine/design/doc.ts' as string), H = await import('/src/engine/design/history.ts' as string);
      const P = await import('/src/engine/design/objectSelection.ts' as string), R = await import('/src/engine/design/render.ts' as string);
      const DA = await import('/src/engine/design/docActions.ts' as string);
      const sid = S.useStore.getState().activeSessionId, W = 1920, H0 = 1080;
      for (let i = 0; i < 50 && !A.activeDoc(sid); i++) await new Promise((r) => setTimeout(r, 100));
      const d = A.activeDoc(sid) ?? DA.ensureDoc(sid, { width: W, height: H0 });
      const cols = Math.ceil(Math.sqrt(objects * W / H0)), cell = W / cols, r = cell * 0.55, f = (v: number) => v.toFixed(2);
      const shapes = Array.from({ length: objects }, (_, i) => {
        const cx = cell / 2 + (i % cols) * cell, cy = cell / 2 + Math.floor(i / cols) * cell;
        const pt = (k: number) => { const a = (2 * Math.PI * k) / nodes, rr = r * (1 + 0.2 * Math.sin(k * 1.7 + i)); return [cx + rr * Math.cos(a), cy + rr * Math.sin(a)]; };
        const p0 = pt(0); let dd = `M${f(p0[0])} ${f(p0[1])}`;
        for (let k = 1; k <= nodes; k++) { const a = pt(k - 0.66), b = pt(k - 0.33), c = pt(k); dd += `C${f(a[0])} ${f(a[1])} ${f(b[0])} ${f(b[1])} ${f(c[0])} ${f(c[1])}`; }
        const box = { x: cx - r * 1.3, y: cy - r * 1.3, w: r * 2.6, h: r * 2.6 };
        return { type: 'path', d: dd + 'Z', box0: box, ...box, fill: `hsl(${(i * 37) % 360} 70% 60%)`, stroke: '#1a2233', strokeWidth: 1, radius: 0 };
      });
      const layer = D.newVectorLayer('Scale', shapes);
      S.setDoc(sid, d.id, (dd: any) => ({ ...dd, width: W, height: H0, layers: [layer], activeLayerId: layer.id }));
      H.dropHistory(d.id); R.resetRetainedPage();
      // The object under the page centre is the one dragged.
      const mid = Math.floor(objects / 2 / cols) * cols + Math.floor(cols / 2), target = layer.shapes[mid];
      P.setObjectPick(d.id, { layerId: layer.id, ids: [target.id] });
      S.setUi({ tool: 'move', selectMode: 'objects', rulers: false, snap: { on: false, page: false, layers: false } });
      const t0 = performance.now();
      await new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())));
      const firstPaintMs = performance.now() - t0;
      (window as any).__vs = { sid, docId: d.id, layerId: layer.id, targetId: target.id, shapes0: layer.shapes, center: [target.x + target.w / 2, target.y + target.h / 2], x0: target.x, y0: target.y };
      return { W, H: H0, cols, firstPaintMs: Math.round(firstPaintMs), center: [target.x + target.w / 2, target.y + target.h / 2], cores: navigator.hardwareConcurrency, dpr: devicePixelRatio, ua: navigator.userAgent };
    }, { objects, nodes });
    log(`phase ${phase} injected, first paint ${fixture.firstPaintMs} ms`);
    await twoFrames(page);
    const c = (await page.locator('canvas.stage-canvas').boundingBox())!;
    const z = Math.min((c.width - 48) / fixture.W, (c.height - 144) / fixture.H, 4);
    const at = (x: number, y: number) => ({ x: c.x + (c.width - fixture.W * z) / 2 + x * z, y: c.y + Math.max(12, (c.height - 120 - fixture.H * z) / 2) + y * z });

    const reps = [];
    for (let rep = 0; rep < 3; rep++) {
      await page.evaluate(async () => {
        const R = await import('/src/engine/design/render.ts' as string);
        const before = R.retainedStats();
        const w = window as any, rec = { gaps: [] as number[][], loaf: [] as any[], before, down: 0, up: 0, last: performance.now(), on: true, obs: null as PerformanceObserver | null };
        w.__rec = rec;
        const tick = () => { const now = performance.now(); rec.gaps.push([now, now - rec.last]); rec.last = now; if (rec.on) requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
        try { rec.obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) rec.loaf.push(e); }); rec.obs.observe({ type: 'long-animation-frame' }); } catch { /* not supported */ }
        // Same start every repetition: the target back in place and picked, the move tool on.
        const S = await import('/src/store/store.ts' as string), P = await import('/src/engine/design/objectSelection.ts' as string);
        const vs = w.__vs;
        S.setDoc(vs.sid, vs.docId, (d: any) => ({ ...d, layers: d.layers.map((l: any) => ({ ...l, shapes: vs.shapes0 })) }));
        P.setObjectPick(vs.docId, { layerId: vs.layerId, ids: [vs.targetId] }); S.setUi({ tool: 'move', selectMode: 'objects' });
        await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
        rec.gaps.length = 0; rec.loaf.length = 0; rec.last = performance.now();
      });
      await mark(`phase${phase}/drag-${rep}`);
      const start = await page.evaluate(() => (window as any).__vs.center);
      const p = at(start[0], start[1]);
      const profile = process.env.VECTOR_PERF_PROFILE && rep === 0 ? await page.context().newCDPSession(page) : null;
      if (profile) { await profile.send('Profiler.enable'); await profile.send('Profiler.setSamplingInterval', { interval: 500 }); await profile.send('Profiler.start'); }
      await page.mouse.move(p.x, p.y);
      await page.evaluate(() => { (window as any).__rec.down = performance.now(); });
      await page.mouse.down();
      for (let i = 1; i <= 30; i++) await page.mouse.move(p.x + i * 2, p.y + i * 1.2);
      await page.evaluate(() => { (window as any).__rec.up = performance.now(); });
      await page.mouse.up();
      // The release (commit, save, previews) is measured apart, over the next 1.5 s.
      await page.waitForTimeout(1500); await twoFrames(page);
      if (profile) { const { profile: prof } = await profile.send('Profiler.stop'); writeFileSync(`${dir}/${label}-phase${phase}.cpuprofile`, JSON.stringify(prof)); await profile.detach(); }
      const m = await page.evaluate(async () => {
        const R = await import('/src/engine/design/render.ts' as string), S = await import('/src/store/store.ts' as string), A = await import('/src/engine/design/actions.ts' as string);
        const w = window as any, rec = w.__rec; rec.on = false;
        for (const e of rec.obs?.takeRecords() ?? []) rec.loaf.push(e); rec.obs?.disconnect();
        const end = performance.now(), inDrag = (t: number) => t >= rec.down && t < rec.up, inRelease = (t: number) => t >= rec.up && t <= end;
        const loafIn = (f: (t: number) => boolean) => rec.loaf.filter((e: any) => f(e.startTime));
        const sum = (es: any[], k: string) => Math.round(es.reduce((a: number, e: any) => a + (e[k] ?? 0), 0));
        const dl = loafIn(inDrag), rl = loafIn(inRelease);
        const rgaps = rec.gaps.filter((g: number[]) => inRelease(g[0])).map((g: number[]) => g[1]);
        const scriptsOf = (es: any[]) => { const by: Record<string, number> = {}; for (const e of es) for (const sc of e.scripts ?? []) { const k = `${sc.sourceFunctionName || sc.invoker || '?'} ${String(sc.sourceURL || '').split('/').pop()}`; by[k] = (by[k] ?? 0) + sc.duration; } return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} ${Math.round(v)}`); };
        // Which object moved, and how far (a drag that lands on another object still drags one object).
        const cur = A.activeDoc(S.useStore.getState().activeSessionId).layers[0].shapes, by0 = new Map(w.__vs.shapes0.map((x: any) => [x.id, x]));
        const movedObjs = cur.filter((x: any) => { const o: any = by0.get(x.id); return o && (o.x !== x.x || o.y !== x.y); });
        const mo: any = movedObjs[0], o0: any = mo && by0.get(mo.id);
        const extra = { dragLoafTotal: sum(dl, 'duration'), dragBlocking: sum(dl, 'blockingDuration'), releaseLoafTotal: sum(rl, 'duration'), releaseBlocking: sum(rl, 'blockingDuration'),
          releaseGapMax: +Math.max(0, ...rgaps).toFixed(1), releaseScripts: scriptsOf(rl), movedObjects: movedObjs.length, movedDist: mo ? +Math.hypot(mo.x - o0.x, mo.y - o0.y).toFixed(1) : 0, wasTarget: mo?.id === w.__vs.targetId };
        const after = R.retainedStats(), b = w.__rec.before;
        const gaps = rec.gaps.filter((g: number[]) => inDrag(g[0])).map((g: number[]) => g[1]).sort((x: number, y: number) => x - y), q = (k: number) => +(gaps[Math.min(gaps.length - 1, Math.floor(k * gaps.length))] ?? 0).toFixed(1);
        const why: Record<string, number> = {}; for (const k of Object.keys(after.fullWhy)) { const n = after.fullWhy[k] - (b.fullWhy[k] ?? 0); if (n) why[k] = n; }
        const d = A.activeDoc(S.useStore.getState().activeSessionId), s = d.layers[0].shapes.find((x: any) => x.id === w.__vs.targetId);
        return { ...extra, frames: gaps.length, gapMedian: q(0.5), gapP95: q(0.95), gapMax: q(1), loafMax: Math.round(Math.max(0, ...dl.map((e: any) => e.duration))),
          plans: { same: after.same - b.same, region: after.region - b.region, full: after.full - b.full, why }, movedBy: s ? +(s.x - w.__vs.x0).toFixed(1) : null };
      });
      reps.push(m); log(`phase ${phase} drag ${rep}: ${JSON.stringify(m)}`);
    }
    // Pixel proof: the retained page after the drags equals a full composition of the same document.
    const proof = await page.evaluate(async () => {
      const R = await import('/src/engine/design/render.ts' as string), S = await import('/src/store/store.ts' as string), A = await import('/src/engine/design/actions.ts' as string);
      const d = A.activeDoc(S.useStore.getState().activeSessionId), scale = 0.5;
      R.resetRetainedPage(); R.composeFrame(d, scale, true);
      const moved = { ...d, layers: d.layers.map((l: any) => ({ ...l, shapes: l.shapes.map((s: any, i: number) => (i === Math.floor(l.shapes.length / 3) ? { ...s, x: s.x + 7, y: s.y + 5 } : s)) })) };
      const kept = R.composeFrame(moved, scale, true), fresh = R.composeFrame(moved, scale, false);
      const a = kept.getContext('2d')!.getImageData(0, 0, kept.width, kept.height).data, b = fresh.getContext('2d')!.getImageData(0, 0, fresh.width, fresh.height).data;
      let diff = 0, max = 0; const where: number[][] = [];
      for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i] - b[i]); if (v > 2) { diff++; if (where.length < 6) { const p = i >> 2; where.push([p % kept.width, Math.floor(p / kept.width), v]); } } max = Math.max(max, v); }
      const st = R.retainedStats(), plan = st.lastPlan as any;
      // The sliced Navigator preview (thumbSlices.ts) equals drawDoc at the same size.
      const T = await import('/src/components/designer/thumbSlices.ts' as string);
      const nav = document.createElement('canvas'); nav.width = 220; nav.height = Math.round(220 * d.height / d.width);
      await new Promise<void>((res) => T.paintDocPreview(nav, d, res));
      const ref = document.createElement('canvas'); ref.width = nav.width; ref.height = nav.height;
      const rc = ref.getContext('2d', { willReadFrequently: true })!; rc.scale(ref.width / d.width, ref.height / d.height); R.drawDoc(rc, d, {});
      const na = nav.getContext('2d')!.getImageData(0, 0, nav.width, nav.height).data, ra = rc.getImageData(0, 0, ref.width, ref.height).data;
      let navOver2 = 0, navMax = 0; for (let i = 0; i < na.length; i++) { const v = Math.abs(na[i] - ra[i]); if (v > 2) navOver2++; navMax = Math.max(navMax, v); }
      return { channelsOver2: diff, max, lastPlan: plan?.kind, region: plan?.rect, where, navOver2, navMax, navChannels: na.length };
    });
    await page.screenshot({ path: `${dir}/${label}-phase${phase}.png` });
    cases.push({ phase, objects, nodes: objects * nodes, ...fixture, zoom: +z.toFixed(3), reps, proof });
    console.log(JSON.stringify({ phase, firstPaintMs: fixture.firstPaintMs, reps, proof }));
  }
  const saved = traced ? await page.evaluate(() => (window as any).__OGS_TRACE__.stop()) : null;
  writeFileSync(`${dir}/${label}.json`, JSON.stringify({ label, traceId, saved, cases, errors }, null, 2));
  expect(errors).toEqual([]);
});
