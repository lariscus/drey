import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const failing = vi.hoisted(() => ({ write: false, rename: false }));

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>();
  const promises = {
    ...original.promises,
    open: async (...args: Parameters<typeof original.promises.open>) => {
      const handle = await original.promises.open(...args);
      if (failing.write) {
        handle.writeFile = () => Promise.reject(Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }));
      }
      return handle;
    },
    rename: (from: fs.PathLike, to: fs.PathLike): Promise<void> =>
      failing.rename ? Promise.reject(Object.assign(new Error('held'), { code: 'EPERM' })) : original.promises.rename(from, to),
  };
  return { ...original, promises };
});

import { atomicWrite } from './atomic-note-write';

describe('atomicWrite', () => {
  let dir: string;
  let file: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-atomic-'));
    file = path.join(dir, 'note.md');
    fs.writeFileSync(file, 'old');
    failing.write = false;
    failing.rename = false;
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('writes in place when another program holds the target', async () => {
    failing.rename = true;
    await atomicWrite(file, 'new');
    expect(fs.readFileSync(file, 'utf8')).toBe('new');
    expect(fs.readdirSync(dir)).toEqual(['note.md']);
  });

  it('leaves the file as it was when the disk is full', async () => {
    failing.write = true;
    await expect(atomicWrite(file, 'new')).rejects.toThrow('no space left');
    expect(fs.readFileSync(file, 'utf8')).toBe('old');
    expect(fs.readdirSync(dir)).toEqual(['note.md']);
  });
});
