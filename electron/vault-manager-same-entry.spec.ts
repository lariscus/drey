import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => os.tmpdir() },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { isSameEntryAs } from './vault-manager';

/**
 * D-124: a rename onto an existing note must be refused. The guard lets a target through only when it is the
 * source itself (the case-only rename, D-74). It compared `dev` and `ino` from a number `stat`, and an NTFS file
 * id is 64 bits: as a number two different files can round to the same `ino` (7 of 2000 pairs measured on
 * 2026-11-19), and the rename then moved the source over the other note.
 */
describe('isSameEntryAs (D-124)', () => {
  let dir = '';
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'same-entry-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('never counts two different files as one, over many pairs', () => {
    const same: string[] = [];
    for (let i = 0; i < 2000; i++) {
      const a = path.join(dir, `old-${i}.md`);
      const b = path.join(dir, `taken-${i}.md`);
      fs.writeFileSync(a, '');
      fs.writeFileSync(b, '');
      if (isSameEntryAs(a, b)) {
        same.push(`${i}`);
      }
    }
    expect(same).toEqual([]);
  });

  it('two names that differ beyond case are never one entry, whatever the disk says', () => {
    const a = path.join(dir, 'Old.md');
    fs.writeFileSync(a, '');
    fs.linkSync(a, path.join(dir, 'Hardlink.md')); // the same file under another name
    expect(isSameEntryAs(a, path.join(dir, 'Hardlink.md'))).toBe(false);
  });

  it.runIf(process.platform === 'win32')('a new casing of the same name is the same entry (D-74)', () => {
    const a = path.join(dir, 'Concepts.md');
    fs.writeFileSync(a, '');
    expect(isSameEntryAs(a, path.join(dir, 'concepts.md'))).toBe(true);
  });
});
