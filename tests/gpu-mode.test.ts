import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.hoisted(() => Object.assign(globalThis, { window: { setTimeout, clearTimeout, addEventListener: () => undefined }, document: { addEventListener: () => undefined, visibilityState: 'visible' } }));
vi.mock('../src/lib/idb', () => ({
  stateDb: { get: async () => undefined, set: async () => undefined, del: async () => undefined },
  cacheDb: { get: async () => undefined, set: async () => undefined },
  getAssetBlob: async () => undefined,
  putAssetBlob: async () => undefined,
}));

import { run } from '../src/engine/commands';
import { createCompositor, getGpuMode, resolveCompositorPreference, setGpuMode } from '../src/engine/gpu/createCompositor';
import { setSettings, useStore } from '../src/store/store';

beforeEach(() => {
  setGpuMode('auto');
  setSettings({ gpuMode: 'auto' });
});

describe('GPU acceleration preference (auto / gpu / cpu)', () => {
  it('resolves backend and WebGL powerPreference safely across modes', () => {
    expect(resolveCompositorPreference('auto', true)).toEqual({ preferred: 'webgl2', powerPreference: 'default' });
    expect(resolveCompositorPreference('gpu', true)).toEqual({ preferred: 'webgl2', powerPreference: 'high-performance' });
    expect(resolveCompositorPreference('cpu', true)).toEqual({ preferred: 'cpu-float', powerPreference: 'default' });
    expect(resolveCompositorPreference('gpu', false)).toEqual({ preferred: 'cpu-float', powerPreference: 'default' });
  });

  it('always falls back to cpu-float when WebGL2/WebGPU are unavailable', async () => {
    const comp = await createCompositor('webgl2', { powerPreference: 'high-performance' });
    expect(comp.kind).toBe('cpu-float');
    comp.dispose();
  });

  it('updates gpuMode via setSettings and via designer.compositor.set_mode command', async () => {
    setSettings({ gpuMode: 'cpu' });
    expect(getGpuMode()).toBe('cpu');

    const res = await run({ cmd: 'designer.compositor.set_mode', args: { mode: 'gpu' } }, { caller: 'agent' });
    expect(res.ok).toBe(true);
    expect(getGpuMode()).toBe('gpu');
    expect(useStore.getState().settings.gpuMode).toBe('gpu');

    const info = await run({ cmd: 'designer.compositor.info', args: {} }, { caller: 'agent' });
    expect(info.ok).toBe(true);
    expect(info.results[0]).toMatchObject({ gpu_mode: 'gpu' });
  });
});
