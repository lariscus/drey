import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveStartFolder, StartFolderError, type StartFolderFs } from './start-folder';

describe('resolveStartFolder (fake file system)', () => {
  const dirs = new Set(['C:\\Vault', 'C:\\Vault\\notes', 'C:\\Users\\me', 'C:\\Other']);
  const fakeFs: StartFolderFs = {
    realpath: async (p) => {
      if (p.toLowerCase() === 'c:\\vault\\link') {
        return 'C:\\Other';
      }
      const hit = [...dirs].find((d) => d.toLowerCase() === p.toLowerCase());
      if (hit === undefined) {
        throw new Error('ENOENT');
      }
      return hit;
    },
    isDirectory: async (p) => dirs.has(p),
  };
  const roots = ['C:\\Vault', 'C:\\Users\\me'];

  it('accepts a root and a folder inside it, case-insensitively', async () => {
    await expect(resolveStartFolder('C:\\Vault', roots, fakeFs, 'win32')).resolves.toBe('C:\\Vault');
    await expect(resolveStartFolder('c:\\vault\\NOTES', roots, fakeFs, 'win32')).resolves.toBe('C:\\Vault\\notes');
    await expect(resolveStartFolder('C:\\Users\\me', roots, fakeFs, 'win32')).resolves.toBe('C:\\Users\\me');
  });

  it.each([
    ['a relative path', 'notes'],
    ['a folder outside every root', 'C:\\Other'],
    ['a link that leads outside', 'C:\\Vault\\link'],
    ['a dot-dot escape', 'C:\\Vault\\..\\Other'],
    ['a missing folder', 'C:\\Vault\\missing'],
  ])('refuses %s', async (_label, cwd) => {
    await expect(resolveStartFolder(cwd, roots, fakeFs, 'win32')).rejects.toBeInstanceOf(StartFolderError);
  });
});

describe('resolveStartFolder (real folders)', () => {
  let base: string;
  let root: string;

  beforeAll(() => {
    base = mkdtempSync(path.join(os.tmpdir(), 'drey-term-cwd-'));
    root = path.join(base, 'vault');
    mkdirSync(path.join(root, 'sub'), { recursive: true });
    mkdirSync(path.join(base, 'outside'));
    writeFileSync(path.join(root, 'note.md'), '# n\n');
    // A junction on Windows needs no rights; it must not open a way out.
    symlinkSync(path.join(base, 'outside'), path.join(root, 'escape'), 'junction');
  });
  afterAll(() => {
    rmSync(base, { recursive: true, force: true });
  });

  it('resolves a sub folder and refuses a file and a junction out of the root', async () => {
    const sub = await resolveStartFolder(path.join(root, 'sub'), [root]);
    expect(path.basename(sub)).toBe('sub');
    await expect(resolveStartFolder(path.join(root, 'note.md'), [root])).rejects.toThrow(/not a folder/);
    await expect(resolveStartFolder(path.join(root, 'escape'), [root])).rejects.toThrow(/inside an open folder/);
  });
});
