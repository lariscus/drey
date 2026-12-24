import fs, { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

/** Another program (a virus scanner, a backup) holds the guard for a moment. */
let held = '';
vi.mock('node:fs', async (original) => {
  const real = await original<typeof import('node:fs')>();
  const rm: typeof real.rmSync = (target, options) => {
    if (target === held) {
      throw Object.assign(new Error('held'), { code: 'EPERM' });
    }
    real.rmSync(target, options);
  };
  return { ...real, default: { ...real, rmSync: rm }, rmSync: rm };
});
const { takeStaleAway } = await import('./stale-file');

let dir: string;
beforeEach(() => (dir = mkdtempSync(path.join(tmpdir(), 'stale-file-'))));
afterEach(() => {
  held = '';
  fs.rmSync(dir, { recursive: true, force: true });
});

it('a guard that cannot be removed does not undo what was done', () => {
  const file = path.join(dir, 'a.lock');
  writeFileSync(file, 'stale');
  held = `${file}.taking`;
  expect(takeStaleAway(file, () => true)).toBe(true);
  expect(existsSync(file)).toBe(false);
  held = '';
  rmSync(`${file}.taking`);
});
