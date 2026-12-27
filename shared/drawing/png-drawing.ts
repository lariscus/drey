/**
 * The drawing inside a `.drawio.png` (ADR-0064): draw.io keeps its XML, URL-encoded, in a `tEXt` chunk named `mxfile`.
 */
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** The keyword of the `tEXt` chunk draw.io stores the diagram under. */
const PNG_DIAGRAM_KEYWORD = 'mxfile';

let crcTable: Uint32Array | null = null;

function crc32(bytes: Uint8Array): number {
  if (crcTable === null) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function latin1(text: string): Uint8Array {
  return Uint8Array.from(text, (char) => char.charCodeAt(0) & 0xff);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, data.length);
  chunk.set(latin1(type), 4);
  chunk.set(data, 8);
  view.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

/**
 * A valid `.drawio.png` for this diagram XML before the editor has drawn
 * it: one transparent pixel carrying the diagram the way draw.io writes it
 * (URL-encoded XML in a `tEXt` chunk).
 */
export function placeholderDiagramPng(xml: string): Uint8Array {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, 1); // width
  view.setUint32(4, 1); // height
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  // zlib stream of one scanline: filter byte 0 + one transparent pixel.
  const pixel = Uint8Array.from([0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00, 0x05, 0x00, 0x01]);
  const parts = [
    Uint8Array.from(PNG_SIGNATURE),
    pngChunk('IHDR', header),
    pngDiagramChunk(xml),
    pngChunk('IDAT', pixel),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/**
 * The diagram XML inside a PNG, or null when the file is not a PNG or
 * carries none -- then it is a plain picture and must not be overwritten.
 */
export function pngDiagramXml(bytes: Uint8Array): string | null {
  if (bytes.length < 8 || PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const end = offset + 8 + length;
    if (end + 4 > bytes.length) {
      return null;
    }
    if (type === 'tEXt') {
      const data = bytes.subarray(offset + 8, end);
      const cut = data.indexOf(0);
      const keyword = cut === -1 ? '' : String.fromCharCode(...data.subarray(0, cut));
      if (keyword === PNG_DIAGRAM_KEYWORD) {
        let value = '';
        // Chunked: `String.fromCharCode(...big)` overflows the call stack.
        for (let i = cut + 1; i < data.length; i += 8192) {
          value += String.fromCharCode(...data.subarray(i, Math.min(i + 8192, data.length)));
        }
        try {
          return decodeURIComponent(value);
        } catch {
          return value;
        }
      }
    }
    if (type === 'IEND') {
      break;
    }
    offset = end + 4;
  }
  return null;
}

function pngDiagramChunk(xml: string): Uint8Array {
  return pngChunk('tEXt', latin1(`${PNG_DIAGRAM_KEYWORD}\0${encodeURIComponent(xml)}`));
}

/** The same PNG picture carrying `xml` as its diagram; null when not a PNG. */
export function pngWithDiagram(bytes: Uint8Array, xml: string): Uint8Array | null {
  if (bytes.length < 8 || PNG_SIGNATURE.some((byte, i) => bytes[i] !== byte)) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const end = offset + 12 + view.getUint32(offset);
    if (end > bytes.length) {
      return null;
    }
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const chunk = bytes.subarray(offset, end);
    const isDiagram =
      type === 'tEXt' &&
      String.fromCharCode(...chunk.subarray(8, 8 + PNG_DIAGRAM_KEYWORD.length + 1)) ===
        `${PNG_DIAGRAM_KEYWORD}\0`;
    if (!isDiagram) {
      parts.push(chunk);
    }
    if (type === 'IHDR') {
      parts.push(pngDiagramChunk(xml));
    }
    offset = end;
  }
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
