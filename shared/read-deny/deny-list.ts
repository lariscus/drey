/**
 * The read deny list (req-540): the files no read tool of
 * Pia's hands to a model — secrets and keys, credential and token files,
 * binary files — whatever folder they sit in. Pure: a path in, the reason it
 * is refused (or null) out. A symlink is judged by where it points; resolving
 * it is the caller's (it needs the file system), {@link resolvedRefusal}
 * judges the answer.
 *
 * D-303: no pattern lives here any more. The decision is the one `ReadGate`
 * (`packages/workspace/src/deny/read-gate.ts`) over the built-in list, the
 * union of this file's old secret names and the repository tools' list; this
 * module keeps its answer's shape and the sentences the tools return.
 */
import { ReadGate } from '../../packages/workspace/src/deny/read-gate';
import { isDescribedPath } from '../described-file';
import { isPicturePath } from '../pictures';

/** Why a path is refused: `secret` (a key or credential file), `binary`, or `outside` (a link that leaves its root). */
export type DenyReason = 'secret' | 'binary' | 'outside';

/** One refusal: the reason and the line a tool returns to the model. */
export interface DenyRefusal {
  readonly reason: DenyReason;
  readonly message: string;
}

/** The refusal for `path` (relative to its vault or repository), or null when it may be read. */
export function deniedPath(path: string): DenyRefusal | null {
  switch (ReadGate.BUILT_IN.refusal(path)?.kind) {
    case 'folder':
      return { reason: 'secret', message: `Error: ${path} is on the read deny list (a folder of keys, credentials, git internals or installed dependencies) and is never read.` };
    case 'secret':
      return { reason: 'secret', message: `Error: ${path} is on the read deny list (a key, credential or token file) and is never read.` };
    case 'binary':
      return { reason: 'binary', message: `Error: ${path} is a binary file and is never read.` };
    default:
      return null;
  }
}

/**
 * {@link deniedPath} for a reader that takes the text out of a PDF, a Word or an Excel file: to it such a file is no binary file, and to one that also
 * looks at `pictures` a picture is none. Every other rule stays.
 */
export function deniedText(path: string, pictures = false): DenyRefusal | null {
  const denied = deniedPath(path);
  return denied?.reason === 'binary' && isOpened(path, pictures) ? null : denied;
}

const isOpened = (path: string, pictures: boolean): boolean => isDescribedPath(path) || (pictures && isPicturePath(path));

/**
 * The refusal for a file whose real location was resolved: `resolved` is its
 * path relative to the same root after following every link, or null when it
 * lies outside the root. The link's own name and its target are both judged.
 */
export function resolvedRefusal(path: string, resolved: string | null): DenyRefusal | null {
  return linkRefusal(path, resolved, { own: deniedPath, target: deniedPath });
}

/** {@link resolvedRefusal} for the reader of {@link deniedText}; under another name than such a file's a link to one stays a binary file. */
export function resolvedTextRefusal(path: string, resolved: string | null, pictures = false): DenyRefusal | null {
  const read: Judge = (at) => deniedText(at, pictures);
  return linkRefusal(path, resolved, { own: read, target: isOpened(path, pictures) ? read : deniedPath });
}

type Judge = (path: string) => DenyRefusal | null;

function linkRefusal(path: string, resolved: string | null, judge: { readonly own: Judge; readonly target: Judge }): DenyRefusal | null {
  const own = judge.own(path);
  if (own !== null) {
    return own;
  }
  if (resolved === null) {
    return { reason: 'outside', message: `Error: ${path} links to a place outside its folder and is never read.` };
  }
  const target = judge.target(resolved);
  return target === null ? null : { reason: target.reason, message: `Error: ${path} links to ${resolved}, which is on the read deny list, and is never read.` };
}

/**
 * `target` relative to `root` (both absolute, already resolved), forward slashes; null when `target` lies
 * outside `root`. A drive-letter path compares without case (Windows file systems ignore it).
 */
export function relativeWithin(root: string, target: string): string | null {
  const slash = (value: string): string => value.split(String.fromCharCode(92)).join('/').replace(/\/+$/, '');
  const base = slash(root);
  const full = slash(target);
  const folded = /^[a-z]:/i.test(base);
  const a = folded ? base.toLowerCase() : base;
  const b = folded ? full.toLowerCase() : full;
  if (b === a) {
    return '';
  }
  return b.startsWith(`${a}/`) ? full.slice(base.length + 1) : null;
}
