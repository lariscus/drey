/**
 * One name per file for every process on this computer (the save lock,
 * ADR-0060): Drey reaches a note as `<vault path>\<rel>`, Drey
 * Service as `<notes root>\<rel>`, and the two may spell the same file
 * differently — another case, an 8.3 short name, a junction or a link on the
 * way. The deepest folder that exists is resolved by the OS (links followed,
 * long names), the rest is appended as given; on Windows and macOS, whose
 * default file systems ignore case, the result is folded to lower case.
 */
import { createHash } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin';

/** `file` as the OS names it: links followed, long names, case folded where the file system ignores it. */
export async function canonicalPath(file: string): Promise<string> {
  const rest: string[] = [];
  let dir = path.resolve(file);
  for (;;) {
    const real = await fsp.realpath(dir).catch(() => null);
    if (real !== null) {
      const whole = rest.length === 0 ? real : path.join(real, ...rest.reverse());
      return caseInsensitive ? whole.toLowerCase() : whole;
    }
    const parent = path.dirname(dir);
    if (parent === dir) {
      const whole = path.resolve(file);
      return caseInsensitive ? whole.toLowerCase() : whole;
    }
    rest.push(path.basename(dir));
    dir = parent;
  }
}

/** The lock file's name for `name`: a hash, so no path, case or length reaches the lock folder. */
export function lockNameOf(name: string): string {
  return createHash('sha256').update(name, 'utf8').digest('hex').slice(0, 40);
}
