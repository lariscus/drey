import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ViewerFormat } from '../shared/formats';
import { formatDimensions } from '../shared/units';
import { ModelLoadError, loadModel, type ModelFiles } from '../renderer/model-load';
import { modelStats } from '../renderer/model-stats';
import type { ThreeModule } from '../renderer/three-types';

const TEST_FILES = path.join(__dirname, '..', 'test-files');

/** The vault, played by the test-files folder (vault paths are relative to it). */
const files: ModelFiles = {
  read: (p) => Promise.resolve(new Uint8Array(readFileSync(path.join(TEST_FILES, ...p.split('/'))))),
  url: (bytes, mime) => URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime })),
};

let three: ThreeModule;

beforeAll(async () => {
  // The texture of the sofa decodes through createImageBitmap, which Node lacks; a stand-in of the right size is enough here.
  // three's FileLoader (the external .bin) reports progress with the browser's ProgressEvent.
  (globalThis as { self?: unknown }).self ??= globalThis;
  (globalThis as { ProgressEvent?: unknown }).ProgressEvent ??= class extends Event {
    constructor(type: string, init: Record<string, unknown> = {}) {
      super(type);
      Object.assign(this, init);
    }
  };
  (globalThis as { createImageBitmap?: unknown }).createImageBitmap ??= () => Promise.resolve({ width: 8, height: 8, close: () => undefined });
  three = (await import('../renderer/three.bundle.mjs' as string)) as ThreeModule;
});

async function measure(rel: string, format: ViewerFormat): Promise<ReturnType<typeof modelStats> & { extra: number }> {
  const loaded = await loadModel(three, format, rel, await files.read(rel), files);
  return { ...modelStats(three, loaded.object), extra: loaded.extraFiles.length };
}

describe('loadModel + modelStats on the free test files', () => {
  it('a .gltf with an external .bin and a texture whose name has a space', async () => {
    const stats = await measure('sofa/sofa.gltf', 'gltf');
    expect(formatDimensions(stats.size, 'cm')).toBe('279.5 × 161.4 × 97.6 cm');
    expect(stats).toMatchObject({ polygons: 12, vertices: 24, meshes: 1, extra: 2 });
    expect(stats.materials).toEqual([{ name: 'Fabric grey', color: expect.stringMatching(/^#[0-9a-f]{6}$/) }]);
  });

  it('a .glb with umlauts, a dash and spaces in its name', async () => {
    const stats = await measure('Regal – Höhe 147 cm.glb', 'glb');
    expect(formatDimensions(stats.size, 'cm')).toBe('77 × 39 × 147 cm');
    expect(stats.materials.map((m) => m.name)).toEqual(['Oak']);
  });

  it('an .obj with its .mtl', async () => {
    const stats = await measure('bracket/bracket.obj', 'obj');
    expect(formatDimensions(stats.size, 'mm')).toBe('120 × 80 × 50 mm');
    expect(stats).toMatchObject({ polygons: 12, extra: 1 });
    expect(stats.materials.map((m) => m.name)).toEqual(['Steel']);
  });

  it('a binary .stl', async () => {
    const stats = await measure('plate.stl', 'stl');
    expect(formatDimensions(stats.size, 'cm')).toBe('30 × 20 × 1 cm');
    expect(stats.polygons).toBe(12);
  });
});

describe('the failure cases the error card names', () => {
  it('a missing texture of a .gltf is reported with its uri', async () => {
    const error = await loadModel(three, 'gltf', 'sofa/broken.gltf', await files.read('sofa/broken.gltf'), files).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ModelLoadError);
    expect(error).toMatchObject({ reason: 'missing', detail: 'textures/missing.png' });
  });

  it('a .gltf that is not JSON is unreadable', async () => {
    const error = await loadModel(three, 'gltf', 'x.gltf', new TextEncoder().encode('{nope'), files).catch((e: unknown) => e);
    expect(error).toMatchObject({ reason: 'unreadable' });
  });

  it('a corrupt .glb rejects instead of resolving to an empty scene', async () => {
    await expect(loadModel(three, 'glb', 'corrupt.glb', await files.read('corrupt.glb'), files)).rejects.toBeDefined();
  });
});
