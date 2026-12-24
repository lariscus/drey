import { statSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RenameLinksRequest } from '../shared/ipc-api';
import { tempDiskIgnoresCase } from './testing/disk-case';
import { createTempVaults, type TempVaults } from './testing/temp-vaults';

const env = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => env.userData },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { LinkRewriter } from '../shared/link-rewrite/rewriter';
import { VaultManager } from './vault-manager';

/** A note another program saves while a rename runs keeps that save, and its links. */
let vaults: TempVaults;
let vault: VaultManager;
let clock = 0;

const RENAME: RenameLinksRequest = { fromRel: 'Old.md', toRel: 'New.md', fromVaultId: 'va', toVaultId: 'va', buffers: [] };

/** A save by another program, each with a later time than the one before. */
function save(rel: string, content: string): void {
  vaults.put(vaults.a, rel, content);
  const file = join(vaults.a, rel);
  const time = statSync(file).mtimeMs / 1000 + ++clock * 10;
  utimesSync(file, time, time);
}

/** Runs `then` after the note was read for the `nth` time. */
function afterRead(rel: string, then: (nth: number) => void): void {
  const read = vault.readFile.bind(vault);
  let nth = 0;
  vi.spyOn(vault, 'readFile').mockImplementation(async (path, ...rest) => {
    const out = await read(path, ...rest);
    if (path === rel) {
      then(++nth);
    }
    return out;
  });
}

beforeEach(() => {
  vaults = createTempVaults();
  env.userData = vaults.userData;
  vault = new VaultManager();
  vaults.put(vaults.a, 'Old.md', 'content');
  vaults.put(vaults.a, 'a.md', 'See [[Old]].');
});

afterEach(() => {
  vi.restoreAllMocks();
  vaults.dispose();
});

describe('LinkRewriter: a note that is saved while the rename runs', () => {
  it('keeps a save made after the notes were read, without a preview', async () => {
    afterRead('a.md', (nth) => nth === 1 && save('a.md', 'New words. See [[Old]].'));
    const result = await new LinkRewriter(vault).apply(RENAME);
    expect(vaults.read(vaults.a, 'a.md')).toBe('New words. See [[New]].');
    expect(result.written).toEqual(['a.md']);
  });

  it('keeps a save made between the last look and the write', async () => {
    afterRead('a.md', (nth) => nth === 2 && save('a.md', 'Later words. See [[Old]].'));
    const result = await new LinkRewriter(vault).apply(RENAME);
    expect(vaults.read(vaults.a, 'a.md')).toBe('Later words. See [[New]].');
    expect(result.failed).toEqual([]);
  });

  it('writes nothing when the last save took the link away', async () => {
    afterRead('a.md', (nth) => nth === 1 && save('a.md', 'No link.'));
    const result = await new LinkRewriter(vault).apply(RENAME);
    expect(vaults.read(vaults.a, 'a.md')).toBe('No link.');
    expect(result.written).toEqual([]);
    expect(result.failed).toEqual([]);
  });

  it('gives up on a note that is saved every time, names it and leaves its text alone', async () => {
    afterRead('a.md', (nth) => save('a.md', `Save ${nth}. See [[Old]].`));
    const result = await new LinkRewriter(vault).apply(RENAME);
    expect(vaults.read(vaults.a, 'a.md')).toMatch(/^Save \d+\. See \[\[Old\]\]\.$/);
    expect(result.written).toEqual([]);
    expect(result.failed).toEqual([{ path: 'a.md', reason: expect.stringContaining('changed') }]);
  });

  it('does not make a note anew that was deleted meanwhile', async () => {
    afterRead('a.md', (nth) => {
      if (nth === 2) {
        void vault.renameEntry('a.md', 'gone.txt', 'va', 'va');
      }
    });
    const write = vault.writeFile.bind(vault);
    vi.spyOn(vault, 'writeFile').mockImplementation(async (...args) => {
      await vi.waitFor(() => expect(vaults.exists(vaults.a, 'gone.txt')).toBe(true));
      return write(...args);
    });
    const result = await new LinkRewriter(vault).apply(RENAME);
    expect(vaults.exists(vaults.a, 'a.md')).toBe(false);
    expect(result.failed.map((left) => left.path)).toEqual(['a.md']);
  });

  it('does not send the links of a rewritten note to an attachment that did not travel', async () => {
    vaults.put(vaults.a, 'x/n.md', '![](one.png)');
    vaults.put(vaults.a, 'x/one.png');
    vaults.put(vaults.a, 'x/two.png');
    vaults.put(vaults.a, 'm.md', '[n](x/n.md)');
    afterRead('x/n.md', (nth) => nth === 1 && save('x/n.md', '![](one.png) ![](two.png)'));
    await new LinkRewriter(vault).apply({ ...RENAME, fromRel: 'x/n.md', toRel: 'y/n.md' });
    expect(vaults.exists(vaults.a, 'y/one.png')).toBe(true);
    expect(vaults.exists(vaults.a, 'x/two.png')).toBe(true);
    expect(vaults.read(vaults.a, 'm.md')).toBe('[n](y/n.md)');
  });
});

describe('LinkRewriter: the name as the caller typed it', () => {
  /** Where the disk tells cases apart nothing has the typed name: the rename says so, and no link is touched. */
  async function refused(fromRel: string, toRel: string): Promise<void> {
    const links = vaults.read(vaults.a, 'a.md');
    await expect(new LinkRewriter(vault).apply({ ...RENAME, fromRel, toRel })).rejects.toThrow(`Not found: ${fromRel}`);
    expect(vaults.read(vaults.a, 'a.md')).toBe(links);
  }

  it('rewrites the links of a note named in another case, and says how the vault spells it', async () => {
    if (!tempDiskIgnoresCase()) {
      return refused('old.md', 'New.md');
    }
    const result = await new LinkRewriter(vault).apply({ ...RENAME, fromRel: 'old.md' });
    expect(vaults.read(vaults.a, 'a.md')).toBe('See [[New]].');
    expect(result.from).toBe('Old.md');
  });

  it('does so for a folder too', async () => {
    vaults.put(vaults.a, 'Work/Sub/n.md');
    vaults.put(vaults.a, 'a.md', '[[Work/Sub/n]]');
    if (!tempDiskIgnoresCase()) {
      return refused('work/sub', 'done');
    }
    const result = await new LinkRewriter(vault).apply({ ...RENAME, fromRel: 'work/sub', toRel: 'done' });
    expect(vaults.read(vaults.a, 'a.md')).toBe('[[done/n]]');
    expect(result.from).toBe('Work/Sub');
  });
});
