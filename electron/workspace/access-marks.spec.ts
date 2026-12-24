import * as fs from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn(), showMessageBox: () => Promise.resolve({ response: 0 }) },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

import type { PiaAccess } from '../../packages/workspace/src/index';
import { decideAccess, foreignFolderOf, vaultAccessOf } from '../../shared/vault-tools';
import { dialog } from 'electron';
import { tempDiskIgnoresCase } from '../testing/disk-case';
import { VaultManager } from '../vault-manager';
import { AccessMarks } from './access-marks';
import { WorkspaceManager } from './workspace-manager';

/** The owner's rule: what is marked keeps its mark when Drey renames or moves it, in every workspace that holds it. */
let tmp = '';
let vaults: VaultManager;
let manager: WorkspaceManager;

/** The step in which a rename of case breaks: out of the name in between, or the one step of a disk that tells cases apart. */
const breaks = (from: unknown, to: string, name: string): boolean => (tempDiskIgnoresCase() ? String(from).includes('.case-rename-') : path.basename(to) === name);

const at = (...parts: string[]): string => path.join(tmp, ...parts);
const dir = (...parts: string[]): string => (fs.mkdirSync(at(...parts), { recursive: true }), at(...parts));
const put = (rel: string, text = 'x'): void => (fs.mkdirSync(path.dirname(at(rel)), { recursive: true }), fs.writeFileSync(at(rel), text));

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-marks-'));
  electronMock.userData = dir('userData');
  vaults = new VaultManager();
  manager = new WorkspaceManager(vaults, at('userData', 'workspace-config.json'));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function workspace(name: string, folders: string[] = []): Promise<string> {
  const made = await manager.create({ name, mainFolder: dir(name), existingFolder: true, folders, readOnlyFolders: [] });
  if (!made.ok) {
    throw new Error(made.error);
  }
  return made.id;
}

const mark = (id: string, key: string, state: 'local' | 'none' | 'open'): void =>
  void manager.update(id, { piaChange: { op: 'set', list: key.includes('/') ? 'folders' : 'sources', key, state } });
const listsOf = (id: string): PiaAccess => manager.state().workspaces.find((ws) => ws.id === id)!.pia!;
const vaultAt = (folder: string): string => vaults.listAllVaults().find((v) => path.resolve(v.path) === path.resolve(folder))!.id;
/** What a reader without the flag gets for a file. */
const read = (vaultId: string, rel: string): string | null => decideAccess(vaultAccessOf(vaults.listWorkspaces(), false), vaultId, rel);

describe('a folder renamed or moved in Drey keeps its mark', () => {
  it('follows the folder itself and a parent, for Private, Deny and Allow', async () => {
    const id = await workspace('notes');
    put('notes/Clients/Acme/a.md');
    put('notes/Clients/Old/a.md');
    mark(id, 'main/Clients/Acme', 'local');
    mark(id, 'main/Clients/Acme/Public', 'open');
    mark(id, 'main/Clients/Old', 'none');
    const vault = vaultAt(at('notes'));

    await vaults.renameEntry('Clients/Acme', 'Clients/Beta', vault);
    expect(read(vault, 'Clients/Beta/a.md')).toBe('local');
    await vaults.renameEntry('Clients', 'Customers', vault);

    expect(listsOf(id).folders).toEqual({ 'main/Customers/Beta': 'local', 'main/Customers/Beta/Public': 'open', 'main/Customers/Old': 'none' });
  });

  it('so does the mark of text from others, which closes nothing', async () => {
    const id = await workspace('notes');
    put('notes/Mails/2026/a.md');
    manager.update(id, { foreignChange: { key: 'main/Mails/2026', on: true } });
    const vault = vaultAt(at('notes'));

    await vaults.renameEntry('Mails', 'Post', vault);

    const access = vaultAccessOf(vaults.listWorkspaces(), false);
    expect(manager.state().workspaces.find((ws) => ws.id === id)!.foreign).toEqual(['main/Post/2026']);
    expect(['Post/2026/a.md', 'Post/b.md'].map((file) => foreignFolderOf(access, vault, file))).toEqual(['Post/2026', null]);
    expect(read(vault, 'Post/2026/a.md')).toBe(read(vault, 'Post/b.md'));
    manager.update(id, { foreignChange: { key: 'main/Post/2026', on: false } });
    expect(fs.readFileSync(at('notes', '.drey', 'workspace.md'), 'utf8')).not.toContain('foreign');
  });

  it('is written in every workspace that holds the folder', async () => {
    const shared = dir('shared');
    put('shared/Acme/a.md');
    const one = await workspace('one', [shared]);
    const two = await workspace('two', [shared]);
    mark(one, 'shared/Acme', 'local');
    mark(two, 'shared/Acme', 'none');

    await vaults.renameEntry('Acme', 'Beta', vaultAt(shared));

    expect(listsOf(one).folders).toEqual({ 'shared/Beta': 'local' });
    expect(listsOf(two).folders).toEqual({ 'shared/Beta': 'none' });
  });

  it('goes with the folder into another source, and into another workspace', async () => {
    const code = dir('code');
    const id = await workspace('notes', [code]);
    const other = await workspace('other');
    put('notes/Acme/a.md');
    put('notes/Beta/a.md');
    mark(id, 'main/Acme', 'local');
    mark(id, 'main/Beta', 'none');

    await vaults.renameEntry('Acme', 'docs/Acme', vaultAt(at('notes')), vaultAt(code));
    await vaults.renameEntry('Beta', 'Beta', vaultAt(at('notes')), vaultAt(at('other')));

    expect(listsOf(id).folders).toEqual({ 'code/docs/Acme': 'local' });
    expect(listsOf(other).folders).toEqual({ 'main/Beta': 'none' });
  });

  it('has the new rule in the file before the folder has its new name, and the old one until after', async () => {
    const id = await workspace('notes');
    put('notes/Acme/a.md');
    mark(id, 'main/Acme', 'local');
    const seen: string[] = [];
    const moving = new VaultManager(undefined, undefined, {
      releaseWhile: async (_vault, op) => {
        seen.push(fs.readFileSync(at('notes', '.drey', 'workspace.md'), 'utf8'));
        return op();
      },
    });
    const again = new WorkspaceManager(moving, at('userData', 'workspace-config.json'));
    again.start();

    await moving.renameEntry('Acme', 'Beta', moving.listVaults()[0]!.id);

    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain('main/Acme: private');
    expect(seen[0]).toContain('main/Beta: private');
    expect(fs.readFileSync(at('notes', '.drey', 'workspace.md'), 'utf8')).not.toContain('main/Acme');
  });

  it('puts the lists back when the rename fails', async () => {
    const id = await workspace('notes');
    put('notes/Acme/a.md');
    mark(id, 'main/Acme', 'local');
    const failing = new VaultManager(undefined, undefined, { releaseWhile: () => Promise.reject(new Error('no')) });
    new WorkspaceManager(failing, at('userData', 'workspace-config.json')).start();

    await expect(failing.renameEntry('Acme', 'Beta', failing.listVaults()[0]!.id)).rejects.toThrow('no');

    expect(fs.readFileSync(at('notes', '.drey', 'workspace.md'), 'utf8')).toContain('main/Acme: private');
    expect(fs.readFileSync(at('notes', '.drey', 'workspace.md'), 'utf8')).not.toContain('main/Beta');
  });

  it('moves no folder while the lists cannot be read, and moves a file', async () => {
    await workspace('notes');
    put('notes/Acme/a.md');
    put('notes/b.md');
    const file = at('notes', '.drey', 'workspace.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n---/, '\npia:\n  folders:\n    main/Acme: privat\n---'));
    const vault = vaultAt(at('notes'));

    await expect(vaults.renameEntry('Acme', 'Beta', vault)).rejects.toThrow('access lists');
    expect(fs.existsSync(at('notes', 'Acme'))).toBe(true);
    await expect(vaults.renameEntry('b.md', 'c.md', vault)).resolves.toBe('c.md');
  });

  it('stays closed under a name an old rule still opens', async () => {
    const id = await workspace('notes');
    put('notes/P/secret/a.md');
    put('notes/P/secret/deep/a.md');
    mark(id, 'main/P', 'local');
    mark(id, 'main/P/pub', 'open');
    mark(id, 'main/P/pub/deep', 'open');
    const vault = vaultAt(at('notes'));

    await vaults.renameEntry('P/secret', 'P/pub', vault);
    expect(read(vault, 'P/pub/a.md')).toBe('local');
    expect(read(vault, 'P/pub/deep/a.md')).toBe('local');

    await vaults.renameEntry('P/pub', 'Elsewhere', vault);
    expect(read(vault, 'Elsewhere/a.md')).toBe('local');
  });

  it('opens by a deliberate move to a place without a rule', async () => {
    const id = await workspace('notes');
    put('notes/P/secret/a.md');
    mark(id, 'main/P', 'local');
    await vaults.renameEntry('P/secret', 'secret', vaultAt(at('notes')));
    expect(read(vaultAt(at('notes')), 'secret/a.md')).toBe('open');
    expect(listsOf(id).folders).toEqual({ 'main/P': 'local' });
  });

  it('keeps the rule when a case-only rename ends halfway, for the name the folder then has', async () => {
    const id = await workspace('notes');
    put('notes/Acme/a.md');
    mark(id, 'main/Acme', 'local');
    const vault = vaultAt(at('notes'));
    const real = fsp.rename;
    const stuck = vi.spyOn(fsp, 'rename').mockImplementation((from, to) => (breaks(from, String(to), 'ACME') ? Promise.reject(new Error('stuck')) : real(from, to)));
    syncBuiltinESMExports();
    try {
      await expect(vaults.renameEntry('Acme', 'ACME', vault)).rejects.toThrow('stuck');
    } finally {
      stuck.mockRestore();
      syncBuiltinESMExports();
    }
    const [left] = fs.readdirSync(at('notes')).filter((name) => name.includes('.case-rename-'));
    expect(left === undefined).toBe(!tempDiskIgnoresCase());
    expect(read(vault, `${left ?? 'Acme'}/a.md`)).toBe('local');
    expect(read(vault, 'Acme/a.md')).toBe('local');
  });

  it('leaves no rule for the name in between when a case-only rename works, or is taken back', async () => {
    const id = await workspace('notes');
    put('notes/Acme/a.md');
    mark(id, 'main/Acme', 'local');
    const vault = vaultAt(at('notes'));
    await vaults.renameEntry('Acme', 'ACME', vault);
    expect(listsOf(id).folders).toEqual({ 'main/ACME': 'local' });
    const real = fsp.rename;
    let failed = false;
    const once = vi.spyOn(fsp, 'rename').mockImplementation((from, to) => (breaks(from, String(to), 'acme') && !failed ? ((failed = true), Promise.reject(new Error('once'))) : real(from, to)));
    syncBuiltinESMExports();
    try {
      await expect(vaults.renameEntry('ACME', 'acme', vault)).rejects.toThrow('once');
    } finally {
      once.mockRestore();
      syncBuiltinESMExports();
    }
    expect(Object.entries(listsOf(id).folders ?? {}).map(([key, state]) => [key.toLowerCase(), state])).toEqual([['main/acme', 'local']]);
  });

  it('follows a folder that a second source reaches through a junction, whichever source renames it', async () => {
    put('code/Acme/a.md');
    put('code/Old/a.md');
    fs.symlinkSync(at('code'), at('door'), 'junction');
    const id = await workspace('notes', [at('code'), at('door')]);
    mark(id, 'door/Acme', 'local');
    mark(id, 'code/Old', 'none');
    const [code, door] = ['code', 'door'].map((name) => manager.state().workspaces[0]!.sources.find((s) => s.name === name)!.vaultId);
    expect(read(code!, 'Acme/a.md')).toBe('local');

    await vaults.renameEntry('Acme', 'Beta', code);
    await vaults.renameEntry('Old', 'Older', door);

    for (const vault of [code!, door!]) {
      expect(read(vault, 'Beta/a.md')).toBe('local');
      expect(read(vault, 'Older/a.md')).toBe('none');
    }
  });

  it('follows a folder whose rule is written through a junction inside a source', async () => {
    put('code/Acme/a.md');
    dir('notes');
    fs.symlinkSync(at('code'), at('notes', 'link'), 'junction');
    const id = await workspace('notes', [at('code')]);
    mark(id, 'main/link/Acme', 'local');
    const code = vaultAt(at('code'));
    expect(read(code, 'Acme/a.md')).toBe('local');
    await vaults.renameEntry('Acme', 'Beta', code);
    expect(read(code, 'Beta/a.md')).toBe('local');
  });

  it('marks a copy as the folder it was made from', async () => {
    const id = await workspace('notes');
    put('notes/Acme/a.md');
    mark(id, 'main/Acme', 'local');
    const copy = await vaults.duplicateEntry('Acme', vaultAt(at('notes')));
    expect(listsOf(id).folders).toEqual({ 'main/Acme': 'local', [`main/${copy}`]: 'local' });
  });

  it('takes a source along that lies in the renamed folder, with its marks', async () => {
    put('notes/repos/acme/a.md');
    const id = await workspace('notes', [at('notes', 'repos', 'acme')]);
    mark(id, 'acme', 'local');
    mark(id, 'acme/tax', 'none');
    const before = vaultAt(at('notes', 'repos', 'acme'));

    await vaults.renameEntry('repos', 'code', vaultAt(at('notes')));

    const source = manager.state().workspaces[0]!.sources.find((s) => s.name === 'acme')!;
    expect(source).toMatchObject({ exists: true, path: path.resolve(at('notes', 'code', 'acme')), vaultId: before });
    expect(listsOf(id)).toMatchObject({ sources: { acme: 'local' }, folders: { 'acme/tax': 'none' } });
    expect(Object.keys(listsOf(id).folders ?? {})).toEqual(['acme/tax']);
    expect(read(vaultAt(at('notes')), 'code/acme/a.md')).toBe('local');
  });
});

describe('a marked folder that becomes a source of its own', () => {
  it('stays marked, and is marked again when the source is removed', async () => {
    const id = await workspace('notes');
    put('notes/Clients/Acme/tax/a.md');
    mark(id, 'main/Clients/Acme', 'local');
    mark(id, 'main/Clients/Acme/tax', 'none');

    await manager.addSource(id, at('notes', 'Clients', 'Acme'));
    expect(read(vaultAt(at('notes', 'Clients', 'Acme')), 'a.md')).toBe('local');
    expect(read(vaultAt(at('notes', 'Clients', 'Acme')), 'tax/a.md')).toBe('none');
    expect(listsOf(id)).toMatchObject({ sources: { Acme: 'local' }, folders: { 'Acme/tax': 'none' } });

    manager.removeSource(id, 'Acme');
    expect(read(vaultAt(at('notes')), 'Clients/Acme/a.md')).toBe('local');
    expect(listsOf(id)).toEqual({ default: 'ask', folders: { 'main/Clients/Acme': 'local', 'main/Clients/Acme/tax': 'none' } });
  });
});

describe('a repository cloned into a marked folder', () => {
  it.each([['the whole main folder', 'main'], ['the folder it lands in', 'main/code']])('inherits a mark on %s', async (_name, key) => {
    vi.spyOn(WorkspaceManager.prototype, 'cloneSource').mockImplementation(() => manager.state());
    const id = await workspace('notes');
    mark(id, key, 'local');
    manager.addClone(id, 'https://example.test/team/code.git');
    put('notes/code/a.md');
    expect(listsOf(id).sources).toMatchObject({ code: 'local' });
    expect(read(vaultAt(at('notes', 'code')), 'a.md')).toBe('local');
    vi.restoreAllMocks();
  });
});

describe('a source located elsewhere', () => {
  it('keeps what closed it where its folder was, also once that folder is gone', async () => {
    put('notes/Clients/Acme/a.md');
    const id = await workspace('notes', [at('notes', 'Clients', 'Acme')]);
    manager.update(id, { piaChange: { op: 'set', list: 'folders', key: 'main/Clients', state: 'local' } });
    manager.update(id, { piaChange: { op: 'set', list: 'folders', key: 'main/Clients/Acme/tax', state: 'none' } });
    fs.rmSync(at('notes', 'Clients', 'Acme'), { recursive: true });
    put('new/Acme/tax/a.md');
    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [at('new', 'Acme')] } as never);

    await manager.locate(id, vaultAt(at('notes', 'Clients', 'Acme')));

    expect(read(vaultAt(at('new', 'Acme')), 'a.md')).toBe('local');
    expect(read(vaultAt(at('new', 'Acme')), 'tax/a.md')).toBe('none');
  });
});

describe('a folder of the same name in another case (Linux)', () => {
  const host = (pia: PiaAccess, stands: (path: string) => boolean, changed = (): void => undefined): { lists: () => PiaAccess; marks: AccessMarks } => {
    let lists = pia;
    const marks = new AccessMarks({
      unread: () => false, refresh: () => undefined,
      workspaces: () => [{ id: 'w', name: 'W', pia: lists, unreadable: false, sources: [{ key: 'main', path: '/n' }] }],
      changeLists: (_id, change) => void (lists = change(lists)),
      sourcesMoved: () => undefined,
      changed,
      folderStands: stands,
    });
    return { lists: () => lists, marks };
  };
  const ACME: PiaAccess = { default: 'ask', folders: { 'main/Acme': 'local' } };

  it('keeps its mark when its neighbour is renamed', () => {
    const { lists, marks } = host(ACME, (folder) => path.basename(folder).toLowerCase() === 'acme');
    marks.follow({ from: '/n/acme', to: '/n/beta', folder: true }).done();
    expect(lists().folders).toEqual({ 'main/Acme': 'local', 'main/beta': 'local' });
  });

  it('and a listener that fails does not make a finished rename look failed', () => {
    const { lists, marks } = host(ACME, () => false, () => {
      throw new Error('window gone');
    });
    expect(() => marks.follow({ from: '/n/acme', to: '/n/beta', folder: true }).done()).not.toThrow();
    expect(lists().folders).toEqual({ 'main/beta': 'local' });
    expect(() => marks.follow({ from: '/n/beta', to: '/n/gone', folder: true }).undone()).not.toThrow();
    expect(lists().folders).toEqual({ 'main/beta': 'local' });
  });
});

describe('a workspace file changed outside Drey', () => {
  it('counts for the next reader, and says so to whoever listens', async () => {
    const id = await workspace('notes');
    put('notes/Acme/a.md');
    const vault = vaultAt(at('notes'));
    expect(read(vault, 'Acme/a.md')).toBe('open');
    const heard = new Promise<boolean>((resolve) => manager.onChange(resolve));
    const file = at('notes', '.drey', 'workspace.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n---/, '\npia:\n  folders:\n    main/Acme: private\n---'));

    expect(read(vault, 'Acme/a.md')).toBe('local');
    expect(listsOf(id).folders).toEqual({ 'main/Acme': 'local' });
    await expect(heard).resolves.toBe(true);
  });

  it('closes the workspace while the file is gone', async () => {
    await workspace('notes');
    put('notes/Acme/a.md');
    fs.rmSync(at('notes', '.drey', 'workspace.md'));
    expect(read(vaultAt(at('notes')), 'Acme/a.md')).toBe('none');
  });
});

describe('a mark whose folder is missing', () => {
  it('stays in force and is named', async () => {
    const id = await workspace('notes');
    put('notes/Acme/a.md');
    put('notes/Beta/a.md');
    mark(id, 'main/Acme', 'local');
    mark(id, 'main/Beta', 'none');
    fs.renameSync(at('notes', 'Acme'), at('notes', 'Gone'));
    expect(manager.state().workspaces[0]!.piaMissing).toEqual(['main/Acme']);
    expect(read(vaultAt(at('notes')), 'Acme/a.md')).toBe('local');
  });
});
