import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: {},
  shell: { trashItem: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { ExternalFileGate } from './external-open';
import { tempDiskIgnoresCase } from './testing/disk-case';
import { VaultManager } from './vault-manager';
import { WorkspaceManager } from './workspace';

let tmp = '';
let vaults: VaultManager;

const at = (...parts: string[]): string => path.join(tmp, ...parts);
const read = (...parts: string[]): string => fs.readFileSync(at(...parts), 'utf8');
const idOf = (name: string): string => vaults.listAllVaults().find((v) => path.basename(v.path) === name)!.id;

function put(text: string, ...parts: string[]): void {
  fs.mkdirSync(path.dirname(at(...parts)), { recursive: true });
  fs.writeFileSync(at(...parts), text);
}

/** `main` (writable) holds `docs/archive` (read only), which holds `drafts` (writable); `other` is writable. */
beforeEach(async () => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-nested-')));
  electronMock.userData = at('userData');
  fs.mkdirSync(at('userData'));
  fs.mkdirSync(at('other'));
  put('old', 'main', 'docs', 'archive', 'a.md');
  put('draft', 'main', 'docs', 'archive', 'drafts', 'd.md');
  put('note', 'main', 'docs', 'n.md');
  vaults = new VaultManager();
  const made = await new WorkspaceManager(vaults, at('userData', 'workspace-config.json')).create({
    name: 'Main',
    color: '#93c47f',
    mainFolder: at('main'),
    folders: [at('other'), at('main', 'docs', 'archive', 'drafts')],
    existingFolder: true,
    readOnlyFolders: [at('main', 'docs', 'archive')],
  });
  expect(made.ok).toBe(true);
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('a read-only folder inside a writable one', () => {
  it('is not written through the outer folder, on any road', async () => {
    const main = idOf('main');
    const attempts: Array<() => Promise<unknown>> = [
      () => vaults.writeFile('docs/archive/a.md', 'x', main),
      () => vaults.writeGuarded('docs/archive/a.md', 'x', main, {}),
      () => vaults.writeBinaryFile('docs/archive/p.png', new Uint8Array([1]), main),
      () => vaults.saveAsset(new Uint8Array([1]), 'png', 'docs/archive/a.md', main),
      () => vaults.createFile('docs/archive/c.md', main),
      () => vaults.createDirectory('docs/archive/sub', main),
      () => vaults.deleteEntry('docs/archive/a.md', main),
      () => vaults.deleteEntry('docs/archive', main),
      () => vaults.renameEntry('docs/archive/a.md', 'docs/a.md', main),
      () => vaults.renameEntry('docs/n.md', 'docs/archive/n.md', main),
      () => vaults.renameEntry('docs/archive', 'docs/old', main),
      () => vaults.copyEntry('docs/n.md', 'docs/archive', main),
    ];
    for (const attempt of attempts) {
      await expect(attempt(), String(attempt)).rejects.toThrow('archive is read only');
    }
    expect(fs.readdirSync(at('main', 'docs', 'archive')).sort()).toEqual(['a.md', 'drafts']);
    expect(read('main', 'docs', 'archive', 'a.md')).toBe('old');
  });

  it('is not written under another spelling; where the disk tells cases apart that is a folder of its own', async () => {
    const write = (): Promise<number> => vaults.writeFile('docs/ARCHIVE/new/b.md', 'x', idOf('main'));
    if (tempDiskIgnoresCase()) {
      await expect(write()).rejects.toThrow('archive is read only');
    } else {
      await write();
      expect(read('main', 'docs', 'ARCHIVE', 'new', 'b.md')).toBe('x');
    }
    expect(fs.readdirSync(at('main', 'docs', 'archive')).sort()).toEqual(['a.md', 'drafts']);
  });

  it('is not taken away with the folder around it', async () => {
    const main = idOf('main');
    await expect(vaults.deleteEntry('docs', main)).rejects.toThrow('archive lies in this folder and is read only');
    await expect(vaults.renameEntry('docs', 'docs', main, idOf('other'))).rejects.toThrow('archive lies in this folder and is read only');
    expect(read('main', 'docs', 'archive', 'a.md')).toBe('old');
    expect(fs.readdirSync(at('other'))).toEqual([]);
  });

  it('moves along, unchanged and still read only, when the folder around it is renamed', async () => {
    await vaults.renameEntry('docs', 'papers', idOf('main'));
    expect(read('main', 'papers', 'archive', 'a.md')).toBe('old');
    await expect(vaults.writeFile('papers/archive/a.md', 'x', idOf('main'))).rejects.toThrow('archive is read only');
  });

  it('leaves the rest of the outer folder and a writable folder inside it writable', async () => {
    const main = idOf('main');
    await vaults.writeFile('docs/n.md', 'new', main);
    await vaults.writeFile('docs/archive/drafts/d.md', 'by main', main);
    expect(read('main', 'docs', 'archive', 'drafts', 'd.md')).toBe('by main');
    await vaults.writeFile('d.md', 'by itself', idOf('drafts'));
    await vaults.copyEntry('docs/archive/a.md', '', main);
    await vaults.deleteEntry('docs/n.md', main);
    expect(read('main', 'a.md')).toBe('old');
  });

  it('is not written through a link, while the link itself can go', async () => {
    const main = idOf('main');
    fs.symlinkSync(at('main', 'docs', 'archive'), at('main', 'link'), 'junction');
    await expect(vaults.writeFile('link/a.md', 'x', main)).rejects.toThrow('archive is read only');
    await vaults.deleteEntry('link', main, { trash: false });
    expect(fs.existsSync(at('main', 'link'))).toBe(false);
    expect(read('main', 'docs', 'archive', 'a.md')).toBe('old');
  });

  it('is not written through a link to what is not there yet', async () => {
    const main = idOf('main');
    fs.symlinkSync(at('main', 'docs', 'archive', 'new'), at('main', 'link'), 'junction');
    for (const attempt of [() => vaults.writeFile('link', 'x', main), () => vaults.writeFile('link/b.md', 'x', main), () => vaults.createDirectory('link/sub', main), () => vaults.renameEntry('docs/n.md', 'link/n.md', main)]) {
      await expect(attempt(), String(attempt)).rejects.toThrow('archive is read only');
    }
    expect(fs.readdirSync(at('main', 'docs', 'archive')).sort()).toEqual(['a.md', 'drafts']);
  });

  it('is refused by the gate of files opened from Explorer too', async () => {
    const gate = new ExternalFileGate(() => vaults.listVaults(), () => undefined);
    gate.admitKept(at('main', 'docs', 'archive', 'a.md'));
    await expect(gate.save({ path: at('main', 'docs', 'archive', 'a.md'), body: 'x' })).rejects.toThrow('archive is read only');
  });
});
