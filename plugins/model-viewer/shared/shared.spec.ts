import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { blendCompression, readBlendThumbnail } from './blend-thumbnail';
import { decodeDataUri, packGlb } from './glb-pack';
import { baseName, classify, docKeyFor, extensionOf, normalizeExtension, normalizeExtensions, parseDocKey } from './formats';
import { externalResources, imageMimeOf, objMaterialLibraries, resolveRelative } from './gltf-resources';
import { DEFAULT_SETTINGS, normalizePrograms, normalizeSettings, programLabel, withProgram } from './settings';
import { formatBytes, formatDimensions, formatLength, lengthValue } from './units';

const TEST_FILES = path.join(__dirname, '..', 'test-files');

describe('formats', () => {
  it('classifies viewer formats and the info-card list, case-insensitively', () => {
    expect(classify('a/Sofa.GLTF', [])).toEqual({ kind: 'viewer', format: 'gltf' });
    expect(classify('plan.dwg', ['.dwg'])).toEqual({ kind: 'info' });
    expect(classify('plan.dwg', [])).toBeNull();
    expect(classify('notes.md', ['.dwg'])).toBeNull();
    expect(extensionOf('.hidden')).toBe('');
  });

  it('normalizes extensions and keeps viewer formats out of the info list', () => {
    expect(normalizeExtension(' BLEND ')).toBe('.blend');
    expect(normalizeExtension('.a b')).toBeNull();
    expect(normalizeExtensions(['dwg', '.DWG', '.glb', 'skp'])).toEqual(['.dwg', '.skp']);
  });

  it('round-trips a doc key with umlauts and spaces', () => {
    const ref = { vaultId: 'v 1', path: 'Möbel/Regal – Höhe 147 cm.glb' };
    expect(parseDocKey(docKeyFor(ref))).toEqual(ref);
    expect(parseDocKey(docKeyFor({ vaultId: null, path: 'x.stl' }))).toEqual({ vaultId: null, path: 'x.stl' });
    expect(parseDocKey('drawio://x')).toBeNull();
    expect(baseName('a/b/c.obj')).toBe('c.obj');
  });
});

describe('units', () => {
  it('formats lengths per unit without trailing zeros', () => {
    expect(lengthValue(2.795, 'cm')).toBe('279.5');
    expect(lengthValue(0.77, 'cm')).toBe('77');
    expect(lengthValue(1.94, 'mm')).toBe('1940');
    expect(formatLength(1.47, 'm')).toBe('1.47 m');
    expect(formatDimensions({ width: 0.77, depth: 0.39, height: 1.47 }, 'cm')).toBe('77 × 39 × 147 cm');
  });

  it('formats file sizes', () => {
    expect(formatBytes(948)).toBe('948 B');
    expect(formatBytes(3.2 * 1024 * 1024)).toBe('3.2 MB');
    expect(formatBytes(48 * 1024 * 1024)).toBe('48 MB');
  });
});

describe('settings', () => {
  it('falls back to defaults for missing or wrong values', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ unit: 'ft', grid: 'yes', infoExtensions: ['DWG', 3, '.obj'] })).toMatchObject({ unit: 'm', grid: true, infoExtensions: ['.dwg'] });
  });

  it('keeps one program per extension and names it', () => {
    const programs = withProgram(withProgram([], 'blend', 'C:\\A\\blender.exe'), '.BLEND', 'C:\\B\\blender.exe');
    expect(programs).toEqual([{ extension: '.blend', program: 'C:\\B\\blender.exe' }]);
    expect(normalizePrograms([...programs, { extension: '.dwg', program: '' }, 'junk'])).toEqual(programs);
    expect(normalizePrograms('junk')).toEqual([]);
    expect(programLabel('C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe')).toBe('Blender');
  });
});

describe('gltf resources', () => {
  it('resolves relative, encoded URIs next to the model and refuses escapes', () => {
    expect(resolveRelative('assets/sofa/sofa.gltf', 'textures/fabric%20grey.png')).toBe('assets/sofa/textures/fabric grey.png');
    expect(resolveRelative('assets/sofa/sofa.gltf', '../shared/wood.jpg')).toBe('assets/shared/wood.jpg');
    expect(resolveRelative('sofa.gltf', '../outside.bin')).toBeNull();
    expect(resolveRelative('sofa.gltf', 'https://example.com/a.bin')).toBeNull();
    expect(resolveRelative('sofa.gltf', 'C:/a.bin')).toBeNull();
  });

  it('lists the external files of the sofa test model', () => {
    const json = JSON.parse(readFileSync(path.join(TEST_FILES, 'sofa', 'sofa.gltf'), 'utf8')) as unknown;
    expect(externalResources(json, 'assets/sofa/sofa.gltf')).toEqual([
      { uri: 'sofa.bin', path: 'assets/sofa/sofa.bin' },
      { uri: 'textures/fabric%20grey.png', path: 'assets/sofa/textures/fabric grey.png' },
    ]);
    expect(externalResources({ buffers: [{ uri: 'data:application/octet-stream;base64,AA==' }] }, 'x.gltf')).toEqual([]);
  });

  it('finds the material libraries of an obj and the MIME type of a texture', () => {
    expect(objMaterialLibraries('mtllib parts.mtl\no x\n', 'm/a.obj')).toEqual([{ uri: 'parts.mtl', path: 'm/parts.mtl' }]);
    expect(imageMimeOf('a/B.JPG')).toBe('image/jpeg');
  });
});

describe('blend thumbnail', () => {
  it('reads the TEST block of a 5.x (v1) file, top row first', () => {
    const bytes = new Uint8Array(readFileSync(path.join(TEST_FILES, 'living-room.blend')));
    expect(blendCompression(bytes)).toBe('none');
    const thumb = readBlendThumbnail(bytes);
    expect(thumb).toMatchObject({ width: 4, height: 2 });
    expect([...(thumb?.rgba.slice(0, 4) ?? [])]).toEqual([0, 0, 255, 255]); // the file stores the bottom (red) row first
    expect([...(thumb?.rgba.slice(16, 20) ?? [])]).toEqual([255, 0, 0, 255]);
  });

  it('reads the legacy 8-byte-pointer layout', () => {
    const head = (code: string, len: number): Buffer => {
      const h = Buffer.alloc(24);
      h.write(code, 0);
      h.writeInt32LE(len, 4);
      return h;
    };
    const data = Buffer.alloc(8 + 4);
    data.writeInt32LE(1, 0);
    data.writeInt32LE(1, 4);
    data.set([1, 2, 3, 4], 8);
    const file = Buffer.concat([Buffer.from('BLENDER-v402'), head('REND', 4), Buffer.alloc(4), head('TEST', data.length), data, head('ENDB', 0)]);
    expect(readBlendThumbnail(new Uint8Array(file))).toEqual({ width: 1, height: 1, rgba: new Uint8Array([1, 2, 3, 4]) });
  });

  it('returns null for a file without a thumbnail, a compressed file or something else', () => {
    expect(readBlendThumbnail(new Uint8Array(Buffer.concat([Buffer.from('BLENDER17-01v0503'), Buffer.alloc(32)])))).toBeNull();
    expect(blendCompression(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd, 0]))).toBe('zstd');
    expect(readBlendThumbnail(new Uint8Array([0x28, 0xb5, 0x2f, 0xfd]))).toBeNull();
    expect(readBlendThumbnail(new Uint8Array(Buffer.from('not a blend')))).toBeNull();
  });
});

describe('packGlb', () => {
  it('moves two buffers into one aligned GLB buffer and every view onto it', () => {
    const json = { asset: { version: '2.0' }, buffers: [{ byteLength: 3, uri: 'a.bin' }, { byteLength: 2, uri: 'data:application/octet-stream;base64,BwgJ' }], bufferViews: [{ buffer: 0, byteOffset: 1 }, { buffer: 1 }] };
    const second = decodeDataUri(json.buffers[1].uri);
    expect([...(second ?? [])]).toEqual([7, 8, 9]);
    const glb = packGlb(json, [new Uint8Array([1, 2, 3]), new Uint8Array([7, 8])]);
    const view = new DataView(glb.buffer);
    expect(view.getUint32(0, true)).toBe(0x46546c67);
    expect(view.getUint32(8, true)).toBe(glb.byteLength);
    const jsonLength = view.getUint32(12, true);
    const packed = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLength))) as { buffers: unknown[]; bufferViews: unknown[] };
    expect(packed.buffers).toEqual([{ byteLength: 8 }]);
    expect(packed.bufferViews).toEqual([{ buffer: 0, byteOffset: 1 }, { buffer: 0, byteOffset: 4 }]);
    const bin = glb.subarray(20 + jsonLength + 8);
    expect([...bin]).toEqual([1, 2, 3, 0, 7, 8, 0, 0]);
  });
});
