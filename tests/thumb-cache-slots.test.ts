import { describe, expect, it, vi } from 'vitest';

const g = vi.hoisted(() => ({ draws: 0 }));
vi.mock('../src/lib/idb', () => ({ blobDb: { get: async () => undefined }, stateDb: {}, cacheDb: {} }));
vi.mock('../src/lib/media', () => ({ createCanvas: (w: number, h: number) => ({ width: w, height: h, getContext: () => ({ fillRect() {}, save() {}, restore() {}, scale() {}, beginPath() {}, stroke() {}, moveTo() {}, lineTo() {} }) }) }));
vi.mock('../src/engine/design/render', () => ({ drawDoc: () => { g.draws++; } }));

import { renderDocThumb, limited, THUMB_JOBS } from '../src/engine/design/docThumb';
import type { DesignDoc } from '../src/engine/types';

const doc = (id: string, over: Partial<DesignDoc> = {}): DesignDoc => ({ id, width: 100, height: 100, background: '#fff', layers: [], updatedAt: 1, ...over } as unknown as DesignDoc);

describe('thumbnail cache', () => {
  it('a change that does not touch updatedAt (only the page colour) draws the thumbnail again', async () => {
    const a = doc('bg1'), n = g.draws;
    await renderDocThumb(a);
    await renderDocThumb(a);
    expect(g.draws).toBe(n + 1); // same object: cached
    await renderDocThumb({ ...a, background: '#ff0000' });
    expect(g.draws).toBe(n + 2); // new object, same updatedAt: drawn again
  });
  it('keeps only the newest object per document id', async () => {
    const first = doc('one'), second = { ...first, background: '#000' };
    await renderDocThumb(first);
    await renderDocThumb(second);
    const n = g.draws;
    await renderDocThumb(second);
    expect(g.draws).toBe(n);
    await renderDocThumb(first); // the older object was dropped from the cache
    expect(g.draws).toBe(n + 1);
  });
});

describe('thumbnail slots', () => {
  it('never runs more than THUMB_JOBS jobs at once, even when new work arrives as one finishes', async () => {
    let active = 0, peak = 0;
    const job = (more: number) => async () => {
      active++; peak = Math.max(peak, active);
      await Promise.resolve();
      if (more > 0) void limited(job(more - 1)); // new work arrives from a job that is about to finish
      active--;
    };
    const all: Array<Promise<void>> = [];
    for (let i = 0; i < 12; i++) all.push(limited(job(i % 3)));
    await Promise.all(all);
    for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(peak).toBeLessThanOrEqual(THUMB_JOBS);
  });
});
