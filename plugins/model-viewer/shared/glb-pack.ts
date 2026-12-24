/**
 * Packs a .gltf and the bytes of its buffers into one binary glTF (req-637).
 *
 * Why: the app's page allows no `fetch` of `blob:` or `data:` URLs
 * (`connect-src`, ADR-0001), and three.js's GLTFLoader fetches every
 * buffer — external `.bin` and inline `data:` alike — with no hook to hand
 * it the bytes. A GLB carries its one buffer inside, so the loader never
 * fetches. All buffers become that one, each 4-byte aligned, and every
 * buffer view is moved onto it. Images keep their `uri` (loaded as
 * pictures, which the page allows) or their buffer view.
 */

interface GltfJson {
  buffers?: { byteLength: number; uri?: string }[];
  bufferViews?: { buffer: number; byteOffset?: number }[];
  [key: string]: unknown;
}

const align = (n: number): number => (n + 3) & ~3;

/** The bytes of a `data:` URI, or null when it is not a base64 or plain data URI. */
export function decodeDataUri(uri: string): Uint8Array | null {
  const match = /^data:[^,]*?(;base64)?,(.*)$/s.exec(uri);
  if (match === null) {
    return null;
  }
  try {
    const text = match[1] !== undefined ? atob(match[2]) : decodeURIComponent(match[2]);
    return Uint8Array.from(text, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** `buffers[i]` holds the bytes of `json.buffers[i]`. */
export function packGlb(json: GltfJson, buffers: readonly Uint8Array[]): Uint8Array {
  const offsets: number[] = [];
  let total = 0;
  for (const bytes of buffers) {
    offsets.push(total);
    total = align(total + bytes.byteLength);
  }
  const bin = new Uint8Array(total);
  buffers.forEach((bytes, index) => bin.set(bytes, offsets[index]));

  const packed: GltfJson = { ...json, buffers: [{ byteLength: total }] };
  packed.bufferViews = (json.bufferViews ?? []).map((view) => ({
    ...view,
    buffer: 0,
    byteOffset: (view.byteOffset ?? 0) + (offsets[view.buffer] ?? 0),
  }));

  const encoder = new TextEncoder();
  const jsonBytes = encoder.encode(JSON.stringify(packed));
  const jsonLength = align(jsonBytes.byteLength);
  const length = 12 + 8 + jsonLength + (total > 0 ? 8 + total : 0);
  const out = new Uint8Array(length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true); // "glTF"
  view.setUint32(4, 2, true);
  view.setUint32(8, length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true); // "JSON"
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.byteLength, 20 + jsonLength);
  if (total > 0) {
    const at = 20 + jsonLength;
    view.setUint32(at, total, true);
    view.setUint32(at + 4, 0x004e4942, true); // "BIN\0"
    out.set(bin, at + 8);
  }
  return out;
}
