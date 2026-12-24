// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelFiles } from './model-load';
import { mountViewer, type ViewerDeps } from './viewer-tab';

const loading = vi.hoisted(() => ({ files: null as unknown }));
vi.mock('./three-loader', () => ({ loadThree: () => Promise.resolve({}) }));
vi.mock('./model-load', () => ({
  ModelLoadError: class extends Error {},
  // A model that is still being read when the tab closes.
  loadModel: (_three: unknown, _format: unknown, _path: unknown, _bytes: unknown, files: unknown) => ((loading.files = files), new Promise(() => undefined)),
}));

afterEach(() => vi.unstubAllGlobals());

describe('the pictures of a model', () => {
  it('are released with the tab, those read after it closed too', async () => {
    const held = new Set<string>();
    let made = 0;
    vi.stubGlobal('URL', Object.assign(URL, {
      createObjectURL: () => (held.add(`blob:${++made}`), `blob:${made}`),
      revokeObjectURL: (url: string) => held.delete(url),
    }));
    const deps = {
      api: {
        ui: { state: () => document.createElement('div'), icon: () => document.createElement('i') },
        vault: { readBinary: () => Promise.resolve(new Uint8Array()) },
        backend: { invoke: () => Promise.resolve(null) },
      },
      t: (key: string) => key,
      store: { value: { grid: true, boundingBox: false, unit: 'm' }, onChange: () => () => undefined },
      actions: {},
    } as unknown as ViewerDeps;
    const close = mountViewer(deps, document.body, { path: 'a.obj', vaultId: 'v1' }, 'obj');
    await vi.waitFor(() => expect(loading.files).not.toBeNull());
    const files = loading.files as ModelFiles;
    files.url(new Uint8Array([1]), 'image/png');
    expect(held.size).toBe(1);
    close();
    files.url(new Uint8Array([2]), 'image/png');
    expect([made, held.size]).toEqual([2, 0]);
  });
});
