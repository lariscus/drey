/**
 * The one decision "may this path be shown to a reader that is not the owner at his own desk" (D-303, owner
 * 2026-12-17: the same deny rules on every door, through one module). Main's repository tools
 * (`shared/repo-tools`), Pia's vault reads and attachments (`shared/read-deny` delegates here), the shape
 * reads' guard, the phone's notes view and the engine's ticket content (`GET /api/tickets/:id/file` and
 * `/diff`) all ask it; none holds a pattern of its own. It is the built-in list and the `deny:` of every
 * workspace that names the folder ({@link DenyList}), and the binary files no text reader shows. Pure string
 * work over a folder-relative path; a link's target is the caller's to resolve and to judge again.
 */
import { isBinaryDocument } from '../../../../shared/external-document';
import { DenyList, type DenyKind } from './deny-list';
import { denySegments } from './path-segments';

/**
 * Why a path is refused: one of the deny list's kinds, a binary file, a path that is not folder-relative, or
 * `unread` — the workspaces' deny lists could not be read, so nothing can be judged.
 */
export type ReadRefusalKind = DenyKind | 'binary' | 'path' | 'unread';

/** A refusal: its kind and the clause that ends "… is not read: " (it never names a pattern). */
export interface ReadRefusal {
  readonly kind: ReadRefusalKind;
  readonly reason: string;
}

/** A raw path as judged: its plain folder-relative form, or the refusal. */
export type ReadEntry = { readonly ok: true; readonly path: string } | { readonly ok: false; readonly refusal: ReadRefusal };

/** Extensions of binary files beside the documents of other programs (`isBinaryDocument`): read as text they are noise or worse. */
const BINARY_EXTENSIONS: ReadonlySet<string> = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'icns', 'avif', 'heic', 'tif', 'tiff', 'psd', 'ai', 'sketch',
  'blend', 'fbx', 'glb', 'gltf', 'obj',
  'zip', 'gz', 'tgz', 'bz2', 'xz', '7z', 'rar', 'tar', 'jar', 'war', 'nupkg', 'whl',
  'exe', 'dll', 'so', 'dylib', 'bin', 'dat', 'o', 'a', 'lib', 'pdb', 'class', 'pyc', 'wasm', 'node',
  'pdf',
  'mp3', 'mp4', 'm4a', 'wav', 'ogg', 'flac', 'mov', 'avi', 'mkv', 'webm',
  'woff', 'woff2', 'ttf', 'otf', 'eot', 'sqlite', 'sqlite3', 'db', 'pack', 'idx',
]);

const REASONS: Readonly<Record<ReadRefusalKind, string>> = {
  folder: 'it lies in a folder the repository tools never read (git internals, installed dependencies or credentials)',
  secret: 'it may hold secrets or keys',
  workspace: "it is on this workspace's deny list",
  binary: 'it is a binary file',
  path: 'it is not a path inside the repository',
  unread: "the workspace's deny list could not be read",
};

const refused = (kind: ReadRefusalKind): ReadRefusal => ({ kind, reason: REASONS[kind] });

/** The path's raw segments (either separator, no empty or `.` parts) — for the traversal check before any name is read. */
const rawSegments = (path: string): string[] => path.replace(/\\/g, '/').split('/').filter((part) => part !== '' && part !== '.');

export class ReadGate {
  /** The built-in list alone — for a folder no workspace names. */
  static readonly BUILT_IN = new ReadGate([new DenyList()]);

  /** D-303: refuses every path — the workspaces could not be read, so their `deny:` lists are unknown. */
  static readonly UNREAD = new ReadGate([], true);

  private constructor(
    private readonly lists: readonly DenyList[],
    private readonly unread = false,
  ) {}

  /** The gate over one workspace's `deny:` entries as read (anything that is no pattern is left out again). */
  static of(entries: readonly unknown[] | undefined): ReadGate {
    return ReadGate.ofAll(entries === undefined ? [] : [entries]);
  }

  /** The gate over the `deny:` lists of every workspace that names the folder: a path any of them denies is denied. */
  static ofAll(lists: readonly (readonly unknown[] | undefined)[]): ReadGate {
    const given = lists.filter((entries): entries is readonly unknown[] => entries !== undefined && entries.length > 0);
    return given.length === 0 ? ReadGate.BUILT_IN : new ReadGate(given.map((entries) => new DenyList(entries)));
  }

  /** The gate over a list already built (the repository tools carry one per repository). */
  static over(list: DenyList): ReadGate {
    return new ReadGate([list]);
  }

  /** Why the folder-relative `path` is never shown, or null when it may be. Case, separators and Windows' spellings do not matter. */
  refusal(path: string): ReadRefusal | null {
    if (this.unread) {
      return refused('unread');
    }
    for (const list of this.lists) {
      const kind = list.kindOf(path);
      if (kind !== null) {
        return refused(kind);
      }
    }
    const name = denySegments(path).at(-1) ?? '';
    const dot = name.lastIndexOf('.');
    return (dot > 0 && BINARY_EXTENSIONS.has(name.slice(dot + 1))) || isBinaryDocument(name) ? refused('binary') : null;
  }

  /**
   * D-321: why `path` is closed to a crew run, or null — the secret files, the credential folders and the `deny:`
   * lists, never a binary file, git's internals or installed dependencies (a run builds with them).
   */
  runRefusal(path: string): ReadRefusal | null {
    if (this.unread) {
      return refused('unread');
    }
    for (const list of this.lists) {
      const kind = list.runKindOf(path);
      if (kind !== null) {
        return refused(kind);
      }
    }
    return null;
  }

  /** Whether every path given may be shown — a detected rename asks with its old and its new path. */
  allows(...paths: readonly string[]): boolean {
    return paths.every((path) => this.refusal(path) === null);
  }

  /**
   * A path as a reader sent it: refused when it is empty, absolute (`/`, a drive, `~`, a share), leaves the
   * folder (`..`) or holds a NUL; else its plain form (forward slashes, no `.` parts), judged by {@link refusal}.
   */
  entry(raw: string): ReadEntry {
    const text = raw.trim();
    const parts = rawSegments(text);
    if (parts.length === 0 || /^([a-zA-Z]:|[\\/]|~)/.test(text) || text.includes('\0') || parts.includes('..')) {
      return { ok: false, refusal: refused('path') };
    }
    const path = parts.join('/');
    const refusal = this.refusal(path);
    return refusal === null ? { ok: true, path } : { ok: false, refusal };
  }
}
