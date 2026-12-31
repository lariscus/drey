import * as fs from 'node:fs';
import * as path from 'node:path';
import type { BinAnswer } from '../../shared/plugin-api';

/**
 * Moves one file into the recycle bin for a plugin (`ctx.files.moveToBin`). There is no way from here to a removal for
 * good: where the bin does not take the file, it stays and the answer says why.
 */
export async function moveFileToBin(file: string, trashItem: (file: string) => Promise<void>): Promise<BinAnswer> {
  if (!path.isAbsolute(file)) {
    return { binned: false, reason: `Not a full path: ${file}` };
  }
  try {
    if ((await fs.promises.lstat(file)).isDirectory()) {
      return { binned: false, reason: 'It is a folder, not a file.' };
    }
    await trashItem(path.normalize(file));
    return { binned: true };
  } catch (error) {
    return { binned: false, reason: error instanceof Error ? error.message : String(error) };
  }
}
