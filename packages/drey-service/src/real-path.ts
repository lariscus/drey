import { realpathSync } from 'node:fs';
import * as path from 'node:path';

/**
 * The one spelling of a path: links and junctions followed, the drive letter and the case as on disk. Inside an asar
 * the system knows no path, there Electron's own look answers. A path that is not there stays as given.
 */
export function realPathOf(file: string): string {
  for (const look of [realpathSync.native, realpathSync]) {
    try {
      return look(file);
    } catch {
      // the next one
    }
  }
  return path.resolve(file);
}

/** Whether `file` lies below `folder`; both as {@link realPathOf} spells them. */
export function liesBelow(file: string, folder: string): boolean {
  const way = path.relative(folder, file);
  return way !== '' && way !== '..' && !way.startsWith(`..${path.sep}`) && !path.isAbsolute(way);
}
