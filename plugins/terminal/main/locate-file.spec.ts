import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { locateFile, nodeLocateFs } from './locate-file';

let base: string;
let vault: string;

beforeAll(() => {
  base = mkdtempSync(path.join(os.tmpdir(), 'locate-'));
  vault = path.join(base, 'my vault');
  mkdirSync(path.join(vault, 'src dir'), { recursive: true });
  mkdirSync(path.join(base, 'other'));
  writeFileSync(path.join(vault, 'src dir', 'a b.ts'), '');
  writeFileSync(path.join(base, 'other', 'secret.txt'), '');
  for (const name of ['report.DOCX', 'macro.xlsm', 'mail.eml', 'tool.exe']) {
    writeFileSync(path.join(vault, name), '');
  }
  symlinkSync(path.join(base, 'other'), path.join(vault, 'way-out'), 'junction');
});

afterAll(() => rmSync(base, { recursive: true, force: true }));

const roots = () => [{ id: 'v', path: vault }];
const locate = (named: string, folder = vault) => locateFile({ path: named, folder }, roots());

describe('the file a terminal names', () => {
  it('is found by its whole path or one from the terminal folder, spaces and all', async () => {
    const found = { vaultId: 'v', path: 'src dir/a b.ts' };
    await expect(locate(path.join(vault, 'src dir', 'a b.ts'), base)).resolves.toEqual(found);
    await expect(locate('src dir/a b.ts')).resolves.toEqual(found);
    await expect(locate('./a b.ts', path.join(vault, 'src dir'))).resolves.toEqual(found);
    // The same file with the drive letter and the names in another case, as Windows reads them.
    if (process.platform === 'win32') {
      await expect(locate(path.join(vault, 'SRC DIR', 'A B.TS').toLowerCase())).resolves.toEqual(found);
    }
  });

  it('is nothing outside the open folders, through a link too, and nothing that is no file', async () => {
    await expect(locate('../other/secret.txt')).resolves.toBeNull();
    await expect(locate(path.join(base, 'other', 'secret.txt'))).resolves.toBeNull();
    await expect(locate('way-out/secret.txt')).resolves.toBeNull();
    await expect(locate('src dir')).resolves.toBeNull();
    await expect(locate('src dir/none.ts')).resolves.toBeNull();
  });

  it('is no document Drey would open in another program; a program file is read as text like any other', async () => {
    for (const name of ['report.DOCX', 'macro.xlsm', 'mail.eml']) {
      await expect(locate(name)).resolves.toBeNull();
    }
    await expect(locate('tool.exe')).resolves.toEqual({ vaultId: 'v', path: 'tool.exe' });
  });

  it.runIf(process.platform === 'win32')('never touches a path to another computer or one without its drive', async () => {
    const fsApi = { realpath: vi.fn(nodeLocateFs.realpath), isFile: vi.fn(nodeLocateFs.isFile) };
    for (const named of ['\\\\host\\share\\a.ts', '//host/share/a.ts', '\\src dir\\a b.ts', 'C:a.ts']) {
      await expect(locateFile({ path: named, folder: vault }, roots(), fsApi)).resolves.toBeNull();
    }
    // Only the folders themselves were looked at.
    expect(fsApi.realpath.mock.calls.every(([asked]) => asked === vault)).toBe(true);
    expect(fsApi.isFile).not.toHaveBeenCalled();
  });
});
