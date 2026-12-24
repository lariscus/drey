import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { leaveWithNothing } from './nothing-to-run';

let home: string;
beforeEach(() => (home = mkdtempSync(path.join(tmpdir(), 'drey-nothing-'))));
afterEach(() => rmSync(home, { recursive: true, force: true }));

it('a service without a part names each one that is missing and no longer starts with Windows', async () => {
  const endAutostart = vi.fn(async () => undefined);
  await leaveWithNothing({ home, missing: [{ id: 'crew', reason: 'no such file' }], endAutostart, out: () => undefined });
  expect(endAutostart).toHaveBeenCalledOnce();
  expect(readFileSync(path.join(home, 'service.log'), 'utf8')).toContain('crew cannot run: no such file');
});

it('leaves also when the entry cannot be taken away', async () => {
  const out = vi.fn();
  await leaveWithNothing({ home, missing: [], endAutostart: () => Promise.reject(new Error('denied')), out });
  expect(out).toHaveBeenCalledWith(expect.stringContaining('denied'));
});
