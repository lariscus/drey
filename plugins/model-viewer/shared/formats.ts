/**
 * Which files the 3D models plugin takes, and how a tab names one (req-637).
 * Pure: shared by the renderer (openers, Files menu) and the specs.
 */

/** Formats the viewer draws with the bundled three.js loaders. */
export const VIEWER_EXTENSIONS = ['.glb', '.gltf', '.obj', '.stl', '.fbx'] as const;
export type ViewerFormat = 'glb' | 'gltf' | 'obj' | 'stl' | 'fbx';

/** Binary formats shown as an info card until Settings changes the list. */
export const DEFAULT_INFO_EXTENSIONS: readonly string[] = ['.blend', '.dwg', '.dxf', '.3ds', '.max', '.skp'];

export type FileClass = { readonly kind: 'viewer'; readonly format: ViewerFormat } | { readonly kind: 'info' };

/** The lower-case extension with its dot (`.gltf`), or `''` for none. */
export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot).toLowerCase();
}

/** `Blend`, `.BLEND `, `blend` → `.blend`; null for anything that is not one plain extension. */
export function normalizeExtension(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  const ext = trimmed.startsWith('.') ? trimmed : `.${trimmed}`;
  return /^\.[a-z0-9][a-z0-9_-]{0,15}$/.test(ext) ? ext : null;
}

/** A clean, de-duplicated list in the given order; viewer formats never become info cards. */
export function normalizeExtensions(raw: readonly string[]): string[] {
  const out: string[] = [];
  for (const item of raw) {
    const ext = normalizeExtension(item);
    if (ext !== null && !out.includes(ext) && !(VIEWER_EXTENSIONS as readonly string[]).includes(ext)) {
      out.push(ext);
    }
  }
  return out;
}

export function classify(path: string, infoExtensions: readonly string[]): FileClass | null {
  const ext = extensionOf(path);
  if ((VIEWER_EXTENSIONS as readonly string[]).includes(ext)) {
    return { kind: 'viewer', format: ext.slice(1) as ViewerFormat };
  }
  return infoExtensions.includes(ext) ? { kind: 'info' } : null;
}

export interface ModelRef {
  readonly vaultId: string | null;
  readonly path: string;
}

const KEY_PREFIX = 'model://';

/** The doc key of a tab: the whole state, vault and path. */
export function docKeyFor(ref: ModelRef): string {
  return `${KEY_PREFIX}${encodeURIComponent(ref.vaultId ?? '')}/${ref.path}`;
}

export function parseDocKey(key: string): ModelRef | null {
  if (!key.startsWith(KEY_PREFIX)) {
    return null;
  }
  const rest = key.slice(KEY_PREFIX.length);
  const cut = rest.indexOf('/');
  if (cut === -1 || cut === rest.length - 1) {
    return null;
  }
  const vault = decodeURIComponent(rest.slice(0, cut));
  return { vaultId: vault === '' ? null : vault, path: rest.slice(cut + 1) };
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** The folder of a vault path, `''` at the root. */
export function dirName(path: string): string {
  const cut = path.lastIndexOf('/');
  return cut === -1 ? '' : path.slice(0, cut);
}
