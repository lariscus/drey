/** The program out of its archive: the one listed file, under a name of Drey's own. No path of the archive is used. */
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { readZipEntries } from '../../../shared/node/zip-entries';
import type { ListedProgram } from './voice-list';

/** Writes the program; false when the archive does not hold the listed one. */
export async function unpackProgram(archive: string, listed: ListedProgram, target: string): Promise<boolean> {
  const program = programIn(await readFile(archive), listed);
  if (program === null) {
    return false;
  }
  await writeFile(target, program, { mode: 0o755, flag: 'wx' });
  return true;
}

export function programIn(archive: Buffer, { entry, bytes, sha256 }: ListedProgram): Buffer | null {
  try {
    const [found] = readZipEntries(archive, (name) => (name === entry ? bytes : null));
    return found !== undefined && found.data.length === bytes && createHash('sha256').update(found.data).digest('hex') === sha256 ? found.data : null;
  } catch {
    return null; // no zip, or an entry larger than listed
  }
}
