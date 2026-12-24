import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * D-172 on the real file system and the real watcher, attached the way
 * `app-services.ts` attaches it (`watchVaultFolder`). On Windows a folder
 * cannot be renamed while a handle is open in a folder below it.
 */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { OwnWriteLedger } from './own-write-ledger';
import type { VaultChangeAnnouncer } from './vault-change-announcer';
import { VaultEntryInUseError } from './vault-entry-in-use';
import { watchVaultFolder } from './vault-fs-watcher';
import { VaultManager } from './vault-manager';
import { VaultWatcher } from './vault-watcher';

const windows = process.platform === 'win32';

let tmp = '';
let vaultA = '';
let vaultB = '';
let watcher: VaultWatcher;
let manager: VaultManager;
let announcer: { announceExternal: ReturnType<typeof vi.fn>; announceFullRefresh: ReturnType<typeof vi.fn> };
/** Raw `fs.watch` handles a test opens to stand in for another program. */
let holders: fs.FSWatcher[] = [];

function put(root: string, rel: string, content = '# x'): void {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

const exists = (root: string, rel: string): boolean => fs.existsSync(path.join(root, rel));

/** Another program with a handle in `rel` -- what a terminal or an editor there does. */
function holdFolder(root: string, rel: string): void {
  holders.push(fs.watch(path.join(root, rel)));
}

function seed(root: string): void {
  put(root, 'concepts/a.md');
  put(root, 'concepts/b.md');
  put(root, 'concepts/sub/c.md');
  put(root, 'concepts/sub/deep/d.md');
  put(root, 'flat/e.md');
}

/** Resolves when `announceExternal` has been called with a batch naming `rel`. */
function externalBatchNaming(rel: string): Promise<void> {
  return vi.waitFor(
    () => {
      const named = announcer.announceExternal.mock.calls.some(([changes]) =>
        [...changes.changedPaths, ...changes.deletedPaths].includes(rel),
      );
      expect(named).toBe(true);
    },
    { timeout: 10_000, interval: 50 },
  );
}

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-d172-'));
  electronMock.userData = path.join(tmp, 'user-data');
  vaultA = path.join(tmp, 'vault-a');
  vaultB = path.join(tmp, 'vault-b');
  for (const dir of [electronMock.userData, vaultA, vaultB]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  seed(vaultA);
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({
      version: 2,
      vaults: [
        { id: 'va', name: 'A', path: vaultA },
        { id: 'vb', name: 'B', path: vaultB },
      ],
      activeVaultId: 'va',
    }),
  );
  const ledger = new OwnWriteLedger();
  announcer = { announceExternal: vi.fn(), announceFullRefresh: vi.fn() };
  manager = new VaultManager(ledger, undefined, {
    releaseWhile: <T>(vaultId: string, op: () => Promise<T>, folder?: string): Promise<T> => watcher.releaseWhile(vaultId, op, folder),
  });
  watcher = new VaultWatcher({
    vaults: () => manager.listVaults().filter((vault) => vault.id === 'va'),
    isEnabled: () => true,
    ledger,
    announcer: announcer as unknown as VaultChangeAnnouncer,
    vaultsInside: (root) => manager.vaultsInside(root),
    watchFactory: watchVaultFolder,
    log: () => undefined,
    debounceMs: 50,
  });
  await watcher.syncFromConfig();
  await watcher.idle();
  announcer.announceFullRefresh.mockClear(); // the first one, once it is ready
});

afterEach(async () => {
  for (const holder of holders) {
    holder.close();
  }
  holders = [];
  await watcher.idle();
  await watcher.stop();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe.runIf(windows)('D-172: what holds a folder on Windows', () => {
  it('not the watcher: another program renames a folder with subfolders, and each note is told at both places', async () => {
    await fsp.rename(path.join(vaultA, 'concepts'), path.join(vaultA, 'document'));
    await externalBatchNaming('document/sub/deep/d.md');
    const told = announcer.announceExternal.mock.calls.map(([changes]) => changes);
    const notes = ['a.md', 'b.md', 'sub/c.md', 'sub/deep/d.md'];
    expect(told.flatMap((changes) => changes.changedPaths).sort()).toEqual(notes.map((note) => `document/${note}`));
    expect(told.flatMap((changes) => changes.deletedPaths).sort()).toEqual(notes.map((note) => `concepts/${note}`));
  });

  it('not the watcher: another program renames the folder of the vault, and the watch ends with the next change', async () => {
    await fsp.rename(vaultA, path.join(tmp, 'moved'));
    fs.mkdirSync(vaultA);
    put(path.join(tmp, 'moved'), 'flat/e.md', '# y');
    await vi.waitFor(() => expect(watcher.isRunning()).toBe(false), { timeout: 10_000, interval: 50 });
    expect(announcer.announceExternal).not.toHaveBeenCalled();
  });

  it('the folder of the vault deleted by another program ends the watch', async () => {
    fs.rmSync(vaultA, { recursive: true });
    await vi.waitFor(() => expect(watcher.isRunning()).toBe(false), { timeout: 10_000, interval: 50 });
    expect(announcer.announceFullRefresh).toHaveBeenCalledExactlyOnceWith();
  });

  it('a folder without a subfolder renames under the watcher', async () => {
    await fsp.rename(path.join(vaultA, 'flat'), path.join(vaultA, 'level'));
    expect(exists(vaultA, 'level/e.md')).toBe(true);
  });

  it('a handle in a subfolder blocks, one on the folder itself does not', async () => {
    await watcher.stop();
    put(vaultA, 'x/y/z.md');
    const self = fs.watch(path.join(vaultA, 'x'));
    await fsp.rename(path.join(vaultA, 'x'), path.join(vaultA, 'x2'));
    self.close();
    holdFolder(vaultA, 'x2/y');
    await expect(fsp.rename(path.join(vaultA, 'x2'), path.join(vaultA, 'x3'))).rejects.toMatchObject({ code: 'EPERM' });
  });
});

describe('D-172: renaming a folder with the watcher on', () => {
  it('renames a folder with subfolders and re-attaches the watcher', async () => {
    await expect(manager.renameEntry('concepts', 'document')).resolves.toBe('document');
    expect(exists(vaultA, 'document/sub/deep/d.md')).toBe(true);
    expect(exists(vaultA, 'concepts')).toBe(false);
    await watcher.idle();
    expect(watcher.isRunning()).toBe(true);
    // The re-attached watcher covers the time it was closed with one refresh,
    // and the app's own rename is not announced as an external change.
    expect(announcer.announceFullRefresh).toHaveBeenCalledTimes(1);
    expect(announcer.announceFullRefresh).toHaveBeenCalledWith('va');
    expect(announcer.announceExternal).not.toHaveBeenCalled();
  });

  it('sees an external change inside the renamed folder afterwards', async () => {
    await manager.renameEntry('concepts', 'document');
    await watcher.idle();
    // The ledger takes every event under the renamed folder for the app's own
    // for its structural TTL (3 s); nothing signals its end, so wait it out.
    await new Promise((resolve) => setTimeout(resolve, 3_100));
    put(vaultA, 'document/sub/deep/new.md');
    await externalBatchNaming('document/sub/deep/new.md');
  });

  it('moves a folder into another folder (a drag)', async () => {
    await expect(manager.renameEntry('concepts', 'flat/concepts')).resolves.toBe('flat/concepts');
    expect(exists(vaultA, 'flat/concepts/sub/deep/d.md')).toBe(true);
    await watcher.idle();
    expect(watcher.isRunning()).toBe(true);
  });

  it('renames and moves a file without closing the watcher', async () => {
    await manager.renameEntry('concepts/sub/c.md', 'concepts/sub/c2.md');
    await manager.renameEntry('concepts/sub/c2.md', 'flat/c2.md');
    expect(exists(vaultA, 'flat/c2.md')).toBe(true);
    expect(announcer.announceFullRefresh).not.toHaveBeenCalled();
  });

  it('a cross-vault move of a folder with the watcher on succeeds', async () => {
    await expect(manager.renameEntry('concepts', 'concepts', 'va', 'vb')).resolves.toBe('concepts');
    expect(exists(vaultB, 'concepts/sub/deep/d.md')).toBe(true);
    expect(exists(vaultA, 'concepts')).toBe(false);
    expect(fs.readdirSync(vaultA).filter((name) => name.startsWith('.'))).toEqual([]);
  });

  it('a folder of the vault the watcher does not watch moves without touching it', async () => {
    seed(vaultB);
    await manager.renameEntry('concepts', 'document', 'vb', 'vb');
    expect(exists(vaultB, 'document/sub/deep/d.md')).toBe(true);
    expect(announcer.announceFullRefresh).not.toHaveBeenCalled();
  });
});

describe.runIf(windows)('D-172: a folder another program holds', () => {
  it('refuses the rename as in use and changes nothing', async () => {
    holdFolder(vaultA, 'concepts/sub');
    const failure = await manager.renameEntry('concepts', 'document').catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(VaultEntryInUseError);
    expect((failure as VaultEntryInUseError).entry).toBe('folder');
    expect(exists(vaultA, 'concepts/sub/deep/d.md')).toBe(true);
    expect(exists(vaultA, 'document')).toBe(false);
    await watcher.idle();
    expect(watcher.isRunning()).toBe(true);
  });

  it('removes the target folders a refused move created', async () => {
    holdFolder(vaultA, 'concepts/sub');
    await expect(manager.renameEntry('concepts', 'archive/2026/concepts')).rejects.toBeInstanceOf(VaultEntryInUseError);
    expect(exists(vaultA, 'archive')).toBe(false);
    expect(exists(vaultA, 'concepts/a.md')).toBe(true);
  });

  it('refuses a cross-vault move before anything is copied', async () => {
    holdFolder(vaultA, 'concepts/sub');
    await expect(manager.renameEntry('concepts', 'concepts', 'va', 'vb')).rejects.toBeInstanceOf(VaultEntryInUseError);
    expect(exists(vaultB, 'concepts')).toBe(false);
    expect(exists(vaultA, 'concepts/sub/deep/d.md')).toBe(true);
    expect(fs.readdirSync(vaultA).filter((name) => name.startsWith('.'))).toEqual([]);
  });
});
