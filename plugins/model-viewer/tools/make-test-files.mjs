/**
 * Writes the plugin's free test files into `test-files/` (req-637). Every
 * file is generated here — no downloaded asset, no licence to track: boxes
 * of known size, so the specs can check the measured dimensions exactly.
 *
 *   node plugins/model-viewer/tools/make-test-files.mjs
 *
 * Idempotent: the same bytes on every run.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, zstdCompressSync } from 'node:zlib';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-files');

/** A box centred on x/z, standing on y = 0: positions, normals, uvs, indices. */
function box(w, h, d) {
  const x = w / 2, z = d / 2;
  const faces = [
    [[1, 0, 0], [[x, 0, z], [x, 0, -z], [x, h, -z], [x, h, z]]],
    [[-1, 0, 0], [[-x, 0, -z], [-x, 0, z], [-x, h, z], [-x, h, -z]]],
    [[0, 1, 0], [[-x, h, z], [x, h, z], [x, h, -z], [-x, h, -z]]],
    [[0, -1, 0], [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]]],
    [[0, 0, 1], [[-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z]]],
    [[0, 0, -1], [[x, 0, -z], [-x, 0, -z], [-x, h, -z], [x, h, -z]]],
  ];
  const pos = [], nor = [], uv = [], idx = [];
  faces.forEach(([n, quad], f) => {
    quad.forEach((p) => { pos.push(...p); nor.push(...n); });
    uv.push(0, 0, 1, 0, 1, 1, 0, 1);
    const o = f * 4;
    idx.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  return { pos, nor, uv, idx, min: [-x, 0, -z], max: [x, h, z] };
}

/** glTF JSON + binary buffer for one box mesh. */
function gltfOf(b, { name, color, texture, bufferUri }) {
  const f32 = (a) => Buffer.from(new Float32Array(a).buffer);
  const parts = [f32(b.pos), f32(b.nor), f32(b.uv), Buffer.from(new Uint16Array(b.idx).buffer)];
  const bin = Buffer.concat(parts);
  let offset = 0;
  const views = parts.map((p, i) => {
    const v = { buffer: 0, byteOffset: offset, byteLength: p.length, target: i === 3 ? 34963 : 34962 };
    offset += p.length;
    return v;
  });
  const material = { name, pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0, roughnessFactor: 0.8 } };
  const json = {
    asset: { version: '2.0', generator: 'Drey model-viewer test files' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [material],
    buffers: [{ byteLength: bin.length, ...(bufferUri ? { uri: bufferUri } : {}) }],
    bufferViews: views,
    accessors: [
      { bufferView: 0, componentType: 5126, count: 24, type: 'VEC3', min: b.min, max: b.max },
      { bufferView: 1, componentType: 5126, count: 24, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: 24, type: 'VEC2' },
      { bufferView: 3, componentType: 5123, count: 36, type: 'SCALAR' },
    ],
  };
  if (texture) {
    json.images = [{ uri: texture }];
    json.textures = [{ source: 0 }];
    material.pbrMetallicRoughness.baseColorTexture = { index: 0 };
  }
  return { json, bin };
}

function glb(json, bin) {
  const pad = (buf, fill) => Buffer.concat([buf, Buffer.alloc((4 - (buf.length % 4)) % 4, fill)]);
  const j = pad(Buffer.from(JSON.stringify(json)), 0x20);
  const b = pad(bin, 0);
  const header = Buffer.alloc(12);
  header.write('glTF', 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + j.length + 8 + b.length, 8);
  const chunk = (data, type) => {
    const h = Buffer.alloc(8);
    h.writeUInt32LE(data.length, 0);
    h.write(type, 4);
    return Buffer.concat([h, data]);
  };
  return Buffer.concat([header, chunk(j, 'JSON'), chunk(b, 'BIN\0')]);
}

const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (buf) => { let c = -1; for (const byte of buf) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ -1) >>> 0; };

/** An 8 × 8 two-tone checker PNG. */
function checkerPng() {
  const size = 8, rows = [];
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) row.push(...((x + y) % 2 ? [120, 126, 134] : [168, 172, 178]));
    rows.push(...row);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(Buffer.from(rows))), chunk('IEND', Buffer.alloc(0))]);
}

function objOf(b, mtl) {
  const lines = [`mtllib ${mtl}`, 'o Bracket', 'usemtl Steel'];
  for (let i = 0; i < b.pos.length; i += 3) lines.push(`v ${b.pos.slice(i, i + 3).map((n) => n.toFixed(4)).join(' ')}`);
  for (let i = 0; i < b.idx.length; i += 3) lines.push(`f ${b.idx.slice(i, i + 3).map((n) => n + 1).join(' ')}`);
  return lines.join('\n') + '\n';
}

function stlOf(b) {
  const tris = b.idx.length / 3;
  const buf = Buffer.alloc(84 + tris * 50);
  buf.write('Drey model-viewer test plate', 0);
  buf.writeUInt32LE(tris, 80);
  for (let t = 0; t < tris; t++) {
    const at = 84 + t * 50;
    const v = b.idx.slice(t * 3, t * 3 + 3);
    b.nor.slice(v[0] * 3, v[0] * 3 + 3).forEach((n, i) => buf.writeFloatLE(n, at + i * 4));
    v.forEach((vi, k) => b.pos.slice(vi * 3, vi * 3 + 3).forEach((p, i) => buf.writeFloatLE(p, at + 12 + k * 12 + i * 4)));
  }
  return buf;
}

/** A minimal Blender 5.x (format v1) file: header, a TEST thumbnail block (4 × 2 px), ENDB. Not openable in Blender. */
function blendWithThumbnail() {
  const head = (code, len) => {
    const h = Buffer.alloc(32);
    h.write(code, 0);
    h.writeBigUInt64LE(16n, 8);
    h.writeBigInt64LE(BigInt(len), 16);
    h.writeBigInt64LE(1n, 24);
    return h;
  };
  const w = 4, hgt = 2;
  const data = Buffer.alloc(8 + w * hgt * 4);
  data.writeInt32LE(w, 0); data.writeInt32LE(hgt, 4);
  for (let i = 0; i < w * hgt; i++) data.set(i < w ? [255, 0, 0, 255] : [0, 0, 255, 255], 8 + i * 4); // bottom row red, top row blue
  const rend = Buffer.alloc(8);
  return Buffer.concat([Buffer.from('BLENDER17-01v0503'), head('REND', rend.length), rend, head('TEST', data.length), data, head('ENDB', 0)]);
}

function write(rel, data) {
  const file = path.join(out, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
}

const sofa = gltfOf(box(2.795, 0.976, 1.614), { name: 'Fabric grey', color: [0.48, 0.5, 0.53, 1], texture: 'textures/fabric%20grey.png', bufferUri: 'sofa.bin' });
write('sofa/sofa.gltf', JSON.stringify(sofa.json, null, 2) + '\n');
write('sofa/sofa.bin', sofa.bin);
write('sofa/textures/fabric grey.png', checkerPng());

const shelf = gltfOf(box(0.77, 1.47, 0.39), { name: 'Oak', color: [0.71, 0.54, 0.35, 1] });
write('Regal – Höhe 147 cm.glb', glb(shelf.json, shelf.bin));

write('bracket/bracket.obj', objOf(box(0.12, 0.05, 0.08), 'bracket.mtl'));
write('bracket/bracket.mtl', 'newmtl Steel\nKd 0.55 0.57 0.6\nNs 40\n');
write('plate.stl', stlOf(box(0.3, 0.01, 0.2)));
write('living-room.blend', blendWithThumbnail());
// Saved the way Blender saves by default (zstd).
write('living-room-compressed.blend', zstdCompressSync(blendWithThumbnail()));

const broken = gltfOf(box(1, 1, 1), { name: 'Missing', color: [1, 1, 1, 1], texture: 'textures/missing.png', bufferUri: 'sofa.bin' });
write('sofa/broken.gltf', JSON.stringify(broken.json, null, 2) + '\n');
write('corrupt.glb', Buffer.from('glTF this is not a binary glTF file'));
console.log(`test files written to ${out}`);
