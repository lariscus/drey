import * as path from 'node:path';
import { liesBelow, realPathOf } from '../real-path';

/**
 * The folder in the service's home that a shipped service runs from, so that an update of Drey can replace Drey's own
 * folder below it (ADR-0164):
 *
 *   runtime/electron-<version>/   the program and what it cannot start without
 *   runtime/service/<hash>/       the service's one file
 *   runtime/parts/<id>/<hash>/    the plugin a part came with
 *   runtime/users/<pid>.json      the versions the service runs from; `<pid>.<note>.json`: a process a part started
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

/** The version `file` belongs to: its folder; null for a file outside the runtime folder. */
export function versionOf(home: string, file: string): string | null {
  const { root } = runtimeFoldersOf(home);
  if (!liesBelow(path.resolve(file), path.resolve(root))) {
    return null;
  }
  const steps = path.relative(path.resolve(root), path.resolve(file)).split(path.sep);
  const depth = steps[0] === 'parts' ? 3 : steps[0] === 'service' ? 2 : 1;
  return steps.length > depth ? path.join(path.resolve(root), ...steps.slice(0, depth)) : null;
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
