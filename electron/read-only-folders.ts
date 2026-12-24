import * as fs from 'node:fs';
import * as path from 'node:path';
import { relativeWithin } from '../shared/read-deny';

export interface MarkedFolder {
  readonly path: string;
  readonly name: string;
  readonly readOnly: boolean;
}

/** What a change does to its target: writes at the place it leads to, or takes the entry itself away (a link, not what it leads to). */
export type ChangeOf = 'content' | 'entry';

/** What the check asks of the disk. */
export interface FolderDisk {
  /** The path with every link followed; throws when it leads nowhere. */
  realpath(target: string): string;
  /** What the link at `target` says; null when no link stands there. */
  linkAt(target: string): string | null;
  /** Names the entry whatever its path is spelled like; null when nothing is there, or where spelling already decides. */
  identity(target: string): string | null;
}

const NODE_DISK: FolderDisk = {
  realpath: (target) => fs.realpathSync.native(target),
  linkAt: (target) => {
    try {
      return fs.readlinkSync(target);
    } catch {
      return null;
    }
  },
  identity: (target) => {
    if (process.platform === 'win32') {
      return null; // the real path has the folder's own spelling, and the comparison ignores case
    }
    try {
      const { dev, ino } = fs.lstatSync(target, { bigint: true }); // a link is not what it leads to
      return `${dev}:${ino}`;
    } catch {
      return null;
    }
  },
};

/** How many links that lead nowhere are followed one after the other, as many as Linux follows. */
const MAX_LINKS = 40;

/** The real place of a path; of one that does not exist yet, below the real place of its nearest folder. A link to what does not exist yet leads there: a write through it makes it. */
function realPlace(target: string, disk: FolderDisk, links = 0): string {
  const resolved = path.resolve(target);
  try {
    return disk.realpath(resolved);
  } catch {
    const at = entryPlace(resolved, disk, links);
    const link = links < MAX_LINKS ? disk.linkAt(resolved) : null;
    return link === null ? at : realPlace(path.resolve(path.dirname(at), link), disk, links + 1);
  }
}

/** Where the entry itself lies: only the folders above it are followed. */
function entryPlace(target: string, disk: FolderDisk, links = 0): string {
  const resolved = path.resolve(target);
  const parent = path.dirname(resolved);
  return parent === resolved ? resolved : path.join(realPlace(parent, disk, links), path.basename(resolved));
}

/** The places a folder stands at: its real one, and that of the link it may be written through. */
const placesOf = (folder: MarkedFolder, disk: FolderDisk): readonly string[] => [realPlace(folder.path, disk), entryPlace(folder.path, disk)];

/**
 * How many folders `target` lies below `root`, 0 for `root` itself; null when outside. Away from Windows a disk that
 * ignores case (a USB stick, an NTFS partition, a Mac) or a folder mounted twice gives one folder several paths, so
 * the folders above are also compared by what they are.
 */
export function stepsBelow(root: string, target: string, disk: FolderDisk = NODE_DISK): number | null {
  const inside = relativeWithin(root, target);
  if (inside !== null) {
    return inside === '' ? 0 : inside.split('/').length;
  }
  const wanted = disk.identity(root);
  let above = wanted === null ? null : target;
  for (let steps = 0; above !== null; steps++) {
    if (disk.identity(above) === wanted) {
      return steps;
    }
    const parent = path.dirname(above);
    above = parent === above ? null : parent;
  }
  return null;
}

/** The read-only folder a change of `target` lands in: folders nest, and the innermost one's mark decides; one folder listed twice is read only when either says so. */
export function readOnlyFolderOf(folders: readonly MarkedFolder[], target: string, change: ChangeOf = 'content', disk: FolderDisk = NODE_DISK): MarkedFolder | null {
  if (!folders.some((folder) => folder.readOnly)) {
    return null;
  }
  const at = change === 'entry' ? entryPlace(target, disk) : realPlace(target, disk);
  let innermost: { readonly folder: MarkedFolder; readonly steps: number } | null = null;
  for (const folder of folders) {
    for (const root of placesOf(folder, disk)) {
      const steps = stepsBelow(root, at, disk);
      if (steps !== null && (innermost === null || steps < innermost.steps || (steps === innermost.steps && folder.readOnly))) {
        innermost = { folder, steps };
      }
    }
  }
  return innermost?.folder.readOnly === true ? innermost.folder : null;
}

/** A read-only folder that goes with the entry `target` when that is taken away, or null. */
export function readOnlyFolderInside(folders: readonly MarkedFolder[], target: string, disk: FolderDisk = NODE_DISK): MarkedFolder | null {
  const marked = folders.filter((folder) => folder.readOnly);
  if (marked.length === 0) {
    return null;
  }
  const at = entryPlace(target, disk);
  return marked.find((folder) => placesOf(folder, disk).some((root) => stepsBelow(at, root, disk) !== null)) ?? null;
}
