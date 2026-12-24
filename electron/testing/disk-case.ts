/** Whether the disk under a folder takes two spellings of a name for one entry. Spec-only: nothing in the app imports this. */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Windows always counts as ignoring case, so no spec asks less of it; elsewhere the temp disk is asked. */
export function tempDiskIgnoresCase(): boolean {
  if (process.platform === 'win32') {
    return true;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-case-'));
  try {
    fs.writeFileSync(path.join(dir, 'a'), '');
    return fs.existsSync(path.join(dir, 'A'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
