import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Reads of another program holding the file: how many fail, and whether a copy fails too. */
const heldReads = vi.hoisted(() => ({ left: 0, copyFails: false }));
const renameControl = vi.hoisted(() => ({ failures: 0, code: 'EBUSY' }));
/** `write`: the disk is full while the temp file is filled; `open`: before it can be made. */
const fullDisk = vi.hoisted(() => ({ at: null as 'write' | 'open' | null }));
const noSpace = vi.hoisted(() => (): Error => Object.assign(new Error('no space left on device'), { code: 'ENOSPC' }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...original,
    rename: async (from: fs.PathLike, to: fs.PathLike): Promise<void> => {
      if (renameControl.failures > 0) {
        renameControl.failures--;
        throw Object.assign(new Error('locked'), { code: renameControl.code });
      }
      return original.rename(from, to);
    },
    open: async (...args: Parameters<typeof original.open>) => {
      if (fullDisk.at === 'open') {
        throw noSpace();
      }
      const handle = await original.open(...args);
      if (fullDisk.at === 'write') {
        handle.writeFile = () => Promise.reject(noSpace());
      }
      return handle;
    },
  };
});

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof import('node:fs')>();
  return {
    ...original,
    readFileSync: ((...args: Parameters<typeof original.readFileSync>) => {
      if (heldReads.left > 0) {
        heldReads.left--;
        throw Object.assign(new Error('held by another program'), { code: 'EBUSY' });
      }
      return original.readFileSync(...args);
    }) as typeof original.readFileSync,
    copyFileSync: (from: fs.PathLike, to: fs.PathLike): void => {
      if (heldReads.copyFails) {
        throw Object.assign(new Error('held by another program'), { code: 'EBUSY' });
      }
      original.copyFileSync(from, to);
    },
    fsyncSync: (fd: number): void => {
      if (fullDisk.at === 'write') {
        throw noSpace();
      }
      original.fsyncSync(fd);
    },
  };
});

import { atomicWriteFile, atomicWriteFileSync, readJsonObjectGuarded } from './safe-file';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-safe-file-'));
  renameControl.failures = 0;
  renameControl.code = 'EBUSY';
  fullDisk.at = null;
  heldReads.left = 0;
  heldReads.copyFails = false;
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('atomicWriteFile', () => {
  it('creates a file and leaves nothing else behind', async () => {
    const file = path.join(dir, 'note.md');
    await atomicWriteFile(file, 'first');
    expect(fs.readFileSync(file, 'utf-8')).toBe('first');
    expect(fs.readdirSync(dir)).toEqual(['note.md']);
  });

  it('replaces an existing file, text and bytes alike', async () => {
    const file = path.join(dir, 'note.md');
    fs.writeFileSync(file, 'old');
    await atomicWriteFile(file, 'Grüße');
    expect(fs.readFileSync(file, 'utf-8')).toBe('Grüße');
    await atomicWriteFile(file, new Uint8Array([1, 2, 3]));
    expect([...fs.readFileSync(file)]).toEqual([1, 2, 3]);
    expect(fs.readdirSync(dir)).toEqual(['note.md']);
  });

  it('retries a rename another program blocked for a moment', async () => {
    const file = path.join(dir, 'note.md');
    fs.writeFileSync(file, 'old');
    renameControl.failures = 2;
    await atomicWriteFile(file, 'new');
    expect(renameControl.failures).toBe(0);
    expect(fs.readFileSync(file, 'utf-8')).toBe('new');
    expect(fs.readdirSync(dir)).toEqual(['note.md']);
  });

  it('falls back to a plain write when the rename keeps failing', async () => {
    const file = path.join(dir, 'note.md');
    fs.writeFileSync(file, 'old');
    renameControl.failures = 99;
    await atomicWriteFile(file, 'new');
    expect(fs.readFileSync(file, 'utf-8')).toBe('new');
    expect(fs.readdirSync(dir)).toEqual(['note.md']);
  });

  it('refuses a read-only file and leaves its content alone', async () => {
    const file = path.join(dir, 'note.md');
    fs.writeFileSync(file, 'old');
    fs.chmodSync(file, 0o444);
    try {
      await expect(atomicWriteFile(file, 'new')).rejects.toThrow();
      expect(fs.readFileSync(file, 'utf-8')).toBe('old');
      expect(fs.readdirSync(dir)).toEqual(['note.md']);
    } finally {
      fs.chmodSync(file, 0o644);
    }
  });
});

describe('a full disk', () => {
  it.each(['write', 'open'] as const)('leaves the file as it was and reports the error (%s)', async (at) => {
    const file = path.join(dir, 'note.md');
    fs.writeFileSync(file, 'old');
    fullDisk.at = at;
    await expect(atomicWriteFile(file, 'new')).rejects.toThrow('no space left');
    expect(fs.readFileSync(file, 'utf-8')).toBe('old');
    expect(fs.readdirSync(dir)).toEqual(['note.md']);
  });

  it('leaves a config file as it was too', () => {
    const file = path.join(dir, 'app-config.json');
    fs.writeFileSync(file, '{"a":1}');
    fullDisk.at = 'write';
    expect(() => atomicWriteFileSync(file, '{"a":2}')).toThrow('no space left');
    expect(fs.readFileSync(file, 'utf-8')).toBe('{"a":1}');
    expect(fs.readdirSync(dir)).toEqual(['app-config.json']);
  });
});

describe('atomicWriteFileSync', () => {
  it('creates and replaces a file without leftovers', () => {
    const file = path.join(dir, 'app-config.json');
    atomicWriteFileSync(file, '{"a":1}');
    atomicWriteFileSync(file, '{"a":2}');
    expect(fs.readFileSync(file, 'utf-8')).toBe('{"a":2}');
    expect(fs.readdirSync(dir)).toEqual(['app-config.json']);
  });
});

describe('readJsonObjectGuarded', () => {
  const now = new Date(2026, 9, 11, 8, 5, 9);

  it('reports a missing file as the first run', () => {
    expect(readJsonObjectGuarded(path.join(dir, 'app-config.json'))).toEqual({ kind: 'missing' });
  });

  it('reads an object, with or without a byte-order mark', () => {
    const file = path.join(dir, 'app-config.json');
    fs.writeFileSync(file, '﻿{"llm":{"model":"x"}}');
    expect(readJsonObjectGuarded(file)).toEqual({ kind: 'ok', value: { llm: { model: 'x' } } });
    expect(fs.readdirSync(dir)).toEqual(['app-config.json']);
  });

  it.each([
    ['an empty file', ''],
    ['a cut-off file', '{"llm":{"apiKey":"sk-'],
    ['an array', '[1,2]'],
  ])('sets %s aside instead of leaving it to be overwritten', (_label, content) => {
    const file = path.join(dir, 'app-config.json');
    fs.writeFileSync(file, content);
    const result = readJsonObjectGuarded(file, now);
    const backupPath = `${file}.corrupt-20261011-080509`;
    expect(result).toMatchObject({ kind: 'unreadable', problem: { filePath: file, backupPath } });
    expect(fs.existsSync(file)).toBe(false);
    expect(fs.readFileSync(backupPath, 'utf-8')).toBe(content);
  });

  it('reads a file another program held for a moment', () => {
    const file = path.join(dir, 'app-config.json');
    fs.writeFileSync(file, '{"a":1}');
    heldReads.left = 2;
    expect(readJsonObjectGuarded(file)).toEqual({ kind: 'ok', value: { a: 1 } });
  });

  it('leaves a file it cannot read where it is, and copies it before the next write', () => {
    const file = path.join(dir, 'app-config.json');
    fs.writeFileSync(file, '{"mine":1}');
    heldReads.left = 99;
    expect(readJsonObjectGuarded(file)).toMatchObject({ kind: 'unreadable', problem: { backupPath: null, leftInPlace: true } });
    heldReads.left = 0;
    expect(fs.readdirSync(dir)).toEqual(['app-config.json']);

    heldReads.copyFails = true;
    expect(() => atomicWriteFileSync(file, '{"defaults":1}')).toThrow('not overwritten');
    expect(fs.readFileSync(file, 'utf-8')).toBe('{"mine":1}');

    heldReads.copyFails = false;
    atomicWriteFileSync(file, '{"defaults":1}');
    atomicWriteFileSync(file, '{"defaults":2}');
    const copies = fs.readdirSync(dir).filter((name) => name.startsWith('app-config.json.unread-'));
    expect(copies).toHaveLength(1);
    expect(fs.readFileSync(path.join(dir, copies[0]!), 'utf-8')).toBe('{"mine":1}');
    expect(fs.readFileSync(file, 'utf-8')).toBe('{"defaults":2}');
  });
});
