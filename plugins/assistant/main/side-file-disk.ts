/** The disk under the files Drey keeps beside a chat (`chat-side-files.ts`). */
import { access, mkdir, readdir, rename, rm, rmdir } from 'node:fs/promises';
import * as path from 'node:path';

export interface SideFileDisk {
  /** Whether a file or a folder is there. */
  exists(target: string): Promise<boolean>;
  /** Removes a file or a folder; one that is not there is no error. */
  remove(target: string): Promise<void>;
  /** Moves a file or a folder, the folders above the new place made first; a file there is replaced. */
  move(from: string, to: string): Promise<void>;
  /** The files below a folder, relative to it. */
  filesIn(folder: string): Promise<readonly string[]>;
  /** Removes the empty folders at and below `folder`; one that holds a file stays. */
  prune(folder: string): Promise<void>;
}

const there = (target: string): Promise<boolean> => access(target).then(() => true, () => false);

async function prune(folder: string): Promise<void> {
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      await prune(path.join(folder, entry.name));
    }
  }
  // A folder that still holds something refuses, and stays.
  await rmdir(folder).catch(() => undefined);
}

export const sideFileDisk: SideFileDisk = {
  exists: there,
  remove: (target) => rm(target, { recursive: true, force: true }),
  move: async (from, to) => {
    await mkdir(path.dirname(to), { recursive: true });
    await rename(from, to);
  },
  filesIn: async (folder) => (await readdir(folder, { withFileTypes: true, recursive: true })).filter((entry) => entry.isFile()).map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name))),
  prune,
};
