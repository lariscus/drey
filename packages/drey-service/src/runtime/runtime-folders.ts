import * as path from 'node:path';
import { liesBelow, realPathOf } from '../real-path';

/**
 * The folder in the service's home that a shipped service runs from, so that an update of Drey can replace Drey's own
 * folder below it (ADR-0164):
 *
 *   runtime/electron-<version>/   the program and what it cannot start without
 *   runtime/service/<hash>/       the service's one file
 *   runtime/parts/<id>/<hash>/    the plugin a part came with
 *   runtime/users/<pid>.json      the versions the service runs from; `<pid>.<hash>.json`: a process a part started
 *
 * A version is written once, under another name first, and never changed. Drey writes them, the service removes them.
 */
export interface RuntimeFolders {
  readonly root: string;
  readonly service: string;
  readonly parts: string;
  readonly users: string;
}

export function runtimeFoldersOf(home: string): RuntimeFolders {
  const root = path.join(home, 'runtime');
  return { root, service: path.join(root, 'service'), parts: path.join(root, 'parts'), users: path.join(root, 'users') };
}

export const ELECTRON_FOLDER = 'electron-';
/** A version that is being written, or on its way out. */
export const UNFINISHED = '.';

/** Two spellings of one name are equal in this one: Windows does not tell large letters from small ones. */
export const sameCase = (name: string): string => (process.platform === 'win32' ? name.toLowerCase() : name);

/**
 * The version `file` belongs to: its folder, seen from the runtime folder; null for a file outside. Both are looked up on
 * the disk first, since the home may be reached by a link or a short name.
 */
export function versionOf(home: string, file: string): string | null {
  const [root, real] = [realPathOf(runtimeFoldersOf(home).root), realPathOf(file)];
  if (!liesBelow(real, root)) {
    return null;
  }
  const steps = path.relative(root, real).split(path.sep);
  const kind = sameCase(steps[0]!);
  const depth = kind === 'parts' ? 3 : kind === 'service' ? 2 : 1;
  return steps.length > depth ? path.join(...steps.slice(0, depth)) : null;
}

/**
 * The folder a copied part may come from: exactly this one, and only when it is really there. A link on the way to it
 * would let the parts of another place in.
 */
export function copiedPartsFolder(home: string): string | null {
  const { parts } = runtimeFoldersOf(home);
  const real = path.join(realPathOf(home), path.relative(home, parts));
  return realPathOf(parts).toLowerCase() === real.toLowerCase() ? parts : null;
}
