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
import { supportsWebGlLayer } from '../src/engine/gpu/webglNormal';
import { setSettings, useStore } from '../src/store/store';

beforeEach(() => {
  setGpuMode('auto');
  setSettings({ gpuMode: 'auto' });
});

describe('GPU acceleration preference (auto / gpu / cpu)', () => {
  it('resolves backend and WebGL powerPreference safely across modes', () => {
    expect(resolveCompositorPreference(undefined, true)).toEqual({ preferred: 'webgl2', powerPreference: 'default' });
    expect(resolveCompositorPreference('auto', true)).toEqual({ preferred: 'webgl2', powerPreference: 'default' });
    expect(resolveCompositorPreference('auto', false)).toEqual({ preferred: 'cpu-float', powerPreference: 'default' });
    expect(resolveCompositorPreference('gpu', true)).toEqual({ preferred: 'webgl2', powerPreference: 'high-performance' });
    expect(resolveCompositorPreference('cpu', true)).toEqual({ preferred: 'cpu-float', powerPreference: 'default' });
    expect(resolveCompositorPreference('gpu', false)).toEqual({ preferred: 'cpu-float', powerPreference: 'default' });
  });

  it('always falls back to cpu-float when WebGL2/WebGPU are unavailable', async () => {
    const comp = await createCompositor('webgl2', { powerPreference: 'high-performance' });
    expect(comp.kind).toBe('cpu-float');
    comp.dispose();
  });

  it('syncs gpuMode on setSettings, direct store rollback/rehydrate, and designer.compositor.set_mode', async () => {
    setSettings({ gpuMode: 'cpu' });
    expect(getGpuMode()).toBe('cpu');

    // Simulate store rehydration / command snapshot rollback bypassing setSettings
    useStore.setState((st) => ({ settings: { ...st.settings, gpuMode: 'auto' } }));
    expect(getGpuMode()).toBe('auto');

    const res = await run({ cmd: 'designer.compositor.set_mode', args: { mode: 'gpu' } }, { caller: 'agent' });
    expect(res.ok).toBe(true);
    expect(getGpuMode()).toBe('gpu');
    expect(useStore.getState().settings.gpuMode).toBe('gpu');

    const info = await run({ cmd: 'designer.compositor.info', args: {} }, { caller: 'agent' });
    expect(info.ok).toBe(true);
    expect(info.results[0]).toMatchObject({ gpu_mode: 'gpu' });
  });

  it('supports separable blend modes and exposure/saturation FX on WebGL2 while keeping blur/offset on CPU', () => {
    expect(supportsWebGlLayer({ visible: true, blend: 'multiply', x: 0, y: 0 })).toBe(true);
    expect(supportsWebGlLayer({ visible: true, blend: 'overlay', x: 0, y: 0, fx: { exposureEv: 0.5, saturation: 1.2 } })).toBe(true);
    expect(supportsWebGlLayer({ visible: true, blend: 'normal', x: 0, y: 0, fx: { blurRadius: 2 } })).toBe(false);
    expect(supportsWebGlLayer({ visible: true, blend: 'normal', x: 10, y: 0 })).toBe(false);
    expect(supportsWebGlLayer({ visible: true, blend: 'hue', x: 0, y: 0 })).toBe(false);
    expect(supportsWebGlLayer({ visible: false, blend: 'hue', x: 10, y: 0 })).toBe(true);
  });
});
