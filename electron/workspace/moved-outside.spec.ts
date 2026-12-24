import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn(), showMessageBox: vi.fn() },
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { dialog } from 'electron';
import { NoteHistoryStore } from '../../packages/workspace/src/note-history/note-history-store';
import type { WorkspaceSourceView } from '../../shared/ipc/workspace';
import { decideAccess, vaultAccessOf } from '../../shared/vault-tools';
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

/** A folder that another program renamed or moved, and the owner shows its new place: it is still the same folder. */
let tmp = '';
let vaults: VaultManager;
let history: NoteHistoryStore;
let manager: WorkspaceManager;

const at = (...parts: string[]): string => path.join(tmp, ...parts);
const dir = (...parts: string[]): string => (fs.mkdirSync(at(...parts), { recursive: true }), at(...parts));
function put(rel: string, text = '# Note'): void {
  fs.mkdirSync(path.dirname(at(rel)), { recursive: true });
  fs.writeFileSync(at(rel), text);
}

function start(): void {
  history = new NoteHistoryStore({ root: at('userData', 'history'), limits: () => ({ enabled: true, keepDays: 30, maxPerFile: 50 }), replace: (file, text) => fs.promises.writeFile(file, text) });
  vaults = new VaultManager(undefined, history);
  manager = new WorkspaceManager(vaults, at('userData', 'workspace-config.json'));
  manager.useKnownNotes((id) => history.paths(id));
  manager.start();
}

async function workspace(name: string, folders: string[] = []): Promise<string> {
  const made = await manager.create({ name, mainFolder: dir(name), existingFolder: true, folders, readOnlyFolders: [] });
  if (!made.ok) {
    throw new Error(made.error);
  }
  return made.id;
}

const sourceOf = (id: string, name: string): WorkspaceSourceView => manager.state().workspaces.find((w) => w.id === id)!.sources.find((s) => s.name === name)!;
const keep = (vaultId: string, relPath: string, content = 'before'): Promise<boolean> => history.capture({ vaultId, relPath, content, origin: 'app' });
const versionsOf = async (vaultId: string, rel: string): Promise<number> => (await history.list(vaultId, rel)).length;
const access = (vaultId: string, rel: string): string | null => decideAccess(vaultAccessOf(vaults.listWorkspaces(), false), vaultId, rel);

/** The owner answers *Locate…* for the source with `folder`. */
async function show(id: string, name: string, folder: string): Promise<void> {
  vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [folder] });
  await manager.locate(id, sourceOf(id, name).vaultId);
}
const answer = (response: number): void => void vi.mocked(dialog.showMessageBox).mockResolvedValueOnce({ response, checkboxChecked: false });

beforeEach(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-moved-')));
  electronMock.userData = dir('userData');
  vi.mocked(dialog.showMessageBox).mockReset();
  vi.mocked(dialog.showOpenDialog).mockReset();
  start();
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('a folder moved outside Drey', () => {
  it('keeps its id and the versions of its notes, in every workspace that holds it and after a restart', async () => {
    put('docs/a.md');
    const one = await workspace('one', [at('docs')]);
    const two = await workspace('two', [at('docs')]);
    const { vaultId } = sourceOf(one, 'docs');
    await keep(vaultId, 'a.md');

    fs.renameSync(at('docs'), at('papers'));
    await show(one, 'docs', at('papers'));

    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    for (const restarted of [false, true]) {
      if (restarted) {
        start();
      }
      expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, path: at('papers'), exists: true });
      expect(sourceOf(two, 'docs')).toMatchObject({ vaultId, path: at('papers'), exists: true });
      expect(await versionsOf(vaultId, 'a.md')).toBe(1);
    }
    expect(fs.readFileSync(at('papers', 'a.md'), 'utf8')).toBe('# Note');
  });

  it('takes the folders in it along, and wins over an id left from a folder that was there before', async () => {
    put('code/app/a.md');
    dir('elsewhere');
    const one = await workspace('one', [at('code'), at('code', 'app'), at('elsewhere')]);
    const [code, app] = [sourceOf(one, 'code').vaultId, sourceOf(one, 'app').vaultId];
    await keep(code, 'app/a.md');
    manager.removeSource(one, 'elsewhere');
    fs.rmdirSync(at('elsewhere'));
    fs.renameSync(at('code'), at('elsewhere'));
    await show(one, 'code', at('elsewhere'));
    expect(sourceOf(one, 'code').vaultId).toBe(code);
    expect(sourceOf(one, 'app')).toMatchObject({ vaultId: app, path: at('elsewhere', 'app'), exists: true });
  });

  it('stays closed by the rule of the folder it lay in, in the other workspace too', async () => {
    put('one/secret/app/a.md');
    const one = await workspace('one', [at('one', 'secret', 'app')]);
    const two = await workspace('two', [at('one'), at('one', 'secret', 'app')]);
    manager.update(two, { piaChange: { op: 'set', list: 'folders', key: 'one/secret', state: 'none' } });
    const { vaultId } = sourceOf(one, 'app');
    manager.switchTo(two);
    expect(access(vaultId, 'a.md')).toBe('none');
    await keep(vaultId, 'a.md');
    fs.renameSync(at('one', 'secret', 'app'), at('app'));
    await show(one, 'app', at('app'));
    expect(sourceOf(two, 'app')).toMatchObject({ vaultId, path: at('app') });
    expect(access(vaultId, 'a.md')).toBe('none');
  });

  it('that is still at its old place stays what it is: the new place is a folder of its own', async () => {
    put('docs/a.md');
    const one = await workspace('one', [at('docs')]);
    const { vaultId } = sourceOf(one, 'docs');
    fs.cpSync(at('docs'), at('copy'), { recursive: true });
    await show(one, 'docs', at('copy'));
    expect(sourceOf(one, 'docs')).toMatchObject({ path: at('copy') });
    expect(sourceOf(one, 'docs').vaultId).not.toBe(vaultId);
    manager.removeSource(one, 'docs');
    await manager.addSource(one, at('docs'));
    expect(sourceOf(one, 'docs').vaultId).toBe(vaultId);
  });

  it('shown at the place of another folder of a workspace is that one', async () => {
    const one = await workspace('one', [dir('docs'), dir('other')]);
    const other = sourceOf(one, 'other').vaultId;
    fs.rmdirSync(at('docs'));
    await show(one, 'docs', at('other'));
    expect(manager.state().workspaces[0]!.sources.map((s) => s.vaultId).slice(1)).toEqual([other, other]);
  });
});

describe('a folder that is evidently another one', () => {
  const git = (folder: string, url: string): void => put(`${folder}/.git/config`, `[remote "origin"]\n\turl = ${url}\n`);

  it('is asked about by the notes that are missing: Cancel changes nothing, Use as another folder makes it a folder of its own', async () => {
    put('docs/a.md');
    put('other/b.md');
    const one = await workspace('one', [at('docs')]);
    const { vaultId } = sourceOf(one, 'docs');
    await keep(vaultId, 'a.md');
    fs.renameSync(at('docs'), at('papers'));

    answer(1);
    await show(one, 'docs', at('other'));
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, path: at('docs') });

    answer(0);
    await show(one, 'docs', at('other'));
    expect(sourceOf(one, 'docs')).toMatchObject({ path: at('other'), exists: true });
    expect(sourceOf(one, 'docs').vaultId).not.toBe(vaultId);
    expect(await versionsOf(vaultId, 'a.md')).toBe(1);
  });

  it('is told by the address of a repository, whatever notes are in it', async () => {
    put('app/a.md');
    git('app', 'https://example.org/app.git');
    const one = await workspace('one', [at('app')]);
    const file = at('one', '.drey', 'workspace.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/(\n\s+path: \.\.\/app)/, '$1\n    url: https://example.org/app'));
    start();
    const { vaultId, url } = sourceOf(one, 'app');
    expect(url).toBe('https://example.org/app');
    await keep(vaultId, 'a.md');
    put('fork/a.md');
    git('fork', 'https://example.org/fork.git');
    fs.renameSync(at('app'), at('moved'));

    answer(2);
    await show(one, 'app', at('fork'));
    expect(dialog.showMessageBox).toHaveBeenCalledOnce();
    expect(sourceOf(one, 'app')).toMatchObject({ vaultId, path: at('app') });
    fs.rmSync(at('moved', 'a.md'));
    await show(one, 'app', at('moved'));
    expect(sourceOf(one, 'app')).toMatchObject({ vaultId, path: at('moved'), exists: true });
  });
});

describe('a main folder moved outside Drey', () => {
  it('is known by the workspace file in it, and keeps its id with those of the folders beside and in it', async () => {
    dir('work', 'one', 'inner');
    put('work/beside/b.md');
    dir('stays');
    const one = await workspace(path.join('work', 'one'), [at('work', 'one', 'inner'), at('work', 'beside'), at('stays')]);
    const before = manager.state().workspaces[0]!.sources;
    await keep(sourceOf(one, 'beside').vaultId, 'b.md');
    fs.renameSync(at('work'), at('job'));
    dir('empty');

    await show(one, before[0]!.name, at('empty'));
    expect(dialog.showMessageBox).toHaveBeenCalledOnce();
    expect(manager.state().workspaces[0]).toMatchObject({ mainFolder: at('work', 'one') });

    await show(one, before[0]!.name, at('job', 'one'));
    const { sources } = manager.state().workspaces[0]!;
    expect(sources.map((s) => [s.path, s.exists])).toEqual([at('job', 'one'), at('job', 'one', 'inner'), at('job', 'beside'), at('stays')].map((folder) => [folder, true]));
    expect(sources.map((s) => s.vaultId)).toEqual(before.map((s) => s.vaultId));
    expect(vaults.getActiveVaultPath()).toBe(at('job', 'one'));
  });

  it('is taken as moved by Add workspace too, and a copy beside the old one is not', async () => {
    const one = await workspace('one');
    const { vaultId } = manager.state().workspaces[0]!.sources[0]!;
    fs.cpSync(at('one'), at('copy'), { recursive: true });
    expect(await manager.openFolder(at('copy'))).toMatchObject({ ok: false });
    fs.rmSync(at('one'), { recursive: true });
    expect(await manager.openFolder(at('copy'))).toEqual({ ok: true, id: one });
    expect(manager.state().workspaces).toMatchObject([{ mainFolder: at('copy'), exists: true, sources: [{ vaultId }] }]);
  });
});
