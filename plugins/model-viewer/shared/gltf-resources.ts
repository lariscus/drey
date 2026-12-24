/**
 * The external files of a .gltf (req-637): buffers and images referenced by
 * a relative `uri` next to the model. The viewer reads each one from the
 * vault and hands three.js a blob URL in its place; nothing is fetched from
 * anywhere else. `data:` URIs stay inline; an absolute or escaping URI is
 * refused (no reach outside the model's vault).
 */
import { dirName } from './formats';

export interface ExternalResource {
  /** The `uri` exactly as the file writes it. */
  readonly uri: string;
  /** The vault path it resolves to, or null when it must not be read. */
  readonly path: string | null;
}

function isRemote(uri: string): boolean {
  return /^[a-z][a-z0-9+.-]*:/i.test(uri) || uri.startsWith('//') || uri.startsWith('/') || uri.startsWith('\\');
}

/** `textures/Stoff%20grau.jpg` next to `assets/sofa/sofa.gltf` → `assets/sofa/textures/Stoff grau.jpg`. */
export function resolveRelative(modelPath: string, uri: string): string | null {
  if (uri.startsWith('data:') || isRemote(uri)) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(uri.split(/[?#]/)[0]);
  } catch {
    return null;
  }
  const parts = dirName(modelPath) === '' ? [] : dirName(modelPath).split('/');
  for (const segment of decoded.replace(/\\/g, '/').split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      if (parts.length === 0) {
        return null;
      }
      parts.pop();
    } else {
      parts.push(segment);
    }
  }
  return parts.length === 0 ? null : parts.join('/');
}

/** Every external `uri` of a glTF JSON document, in file order, without duplicates. */
export function externalResources(gltf: unknown, modelPath: string): ExternalResource[] {
  if (typeof gltf !== 'object' || gltf === null) {
    return [];
  }
  const doc = gltf as Record<string, unknown>;
  const out: ExternalResource[] = [];
  for (const list of [doc['buffers'], doc['images']]) {
    if (!Array.isArray(list)) {
      continue;
    }
    for (const item of list as unknown[]) {
      const uri = typeof item === 'object' && item !== null ? (item as Record<string, unknown>)['uri'] : undefined;
      if (typeof uri !== 'string' || uri.startsWith('data:') || out.some((r) => r.uri === uri)) {
        continue;
      }
      out.push({ uri, path: resolveRelative(modelPath, uri) });
    }
  }
  return out;
}

/** The `mtllib` files an .obj names, resolved next to it. */
export function objMaterialLibraries(objText: string, modelPath: string): ExternalResource[] {
  const out: ExternalResource[] = [];
  for (const line of objText.split(/\r?\n/)) {
    const match = /^\s*mtllib\s+(.+?)\s*$/.exec(line);
    if (match !== null && !out.some((r) => r.uri === match[1])) {
      out.push({ uri: match[1], path: resolveRelative(modelPath, match[1]) });
    }
  }
  return out;
}

/** MIME type of an image a model references, for its blob. */
export function imageMimeOf(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const map: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', ktx2: 'image/ktx2', bmp: 'image/bmp' };
  return map[ext] ?? 'application/octet-stream';
}
