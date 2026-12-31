import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import type { ShownFolder } from '../shared/plugin-api';
import { isPathInside } from './path-guard';

/**
 * The folders outside the vaults whose files a plugin shows in the window (`ctx.files.show`). Each stands under
 * `drey-asset:` with a host nobody can guess, so that a note which names an address reaches no such file.
 */
export class ShownFolders {
  private readonly folders = new Map<string, string>();

  show(folder: string): ShownFolder {
    if (!path.isAbsolute(folder)) {
      throw new Error(`Not a full path: ${folder}`);
    }
    const host = `folder-${randomBytes(16).toString('hex')}`;
    this.folders.set(host, path.normalize(folder));
    return { address: `drey-asset://${host}/asset/`, end: () => void this.folders.delete(host) };
  }

  /** The file behind an address; null for an unknown host and for a path that leaves the folder. */
  resolve(host: string, relativePath: string): string | null {
    const folder = this.folders.get(host);
    if (folder === undefined || relativePath === '' || relativePath.includes('\0')) {
      return null;
    }
    const file = path.resolve(folder, relativePath);
    return isPathInside(folder, file) ? file : null;
  }
}
