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

/**
 * After a *Locate* no folder is more open than before it: what closed it by its old place comes along. Where that
 * cannot be ensured, nothing changes and Drey says why.
 */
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


const MARKS = [
  { mark: 'private', state: 'local' as const, reads: 'local' },
  { mark: 'no access', state: 'none' as const, reads: 'none' },
];
const main = (id: string): WorkspaceSourceView => manager.state().workspaces.find((w) => w.id === id)!.sources[0]!;
const mark = (id: string, key: string, state: 'local' | 'none' | 'open', list: 'folders' | 'sources' = 'folders'): void => void manager.update(id, { piaChange: { op: 'set', list, key, state } });
const said = (): Electron.MessageBoxOptions => vi.mocked(dialog.showMessageBox).mock.lastCall![0] as unknown as Electron.MessageBoxOptions;

/** Main `work/one` with the sources `work`, `work/beside` and `work/one/inner`, each with a note Drey knows. */
async function nested(): Promise<{ one: string; ids: Readonly<Record<'one' | 'beside' | 'inner', string>> }> {
  ['work/one/m.md', 'work/one/deep/d.md', 'work/one/inner/i.md', 'work/beside/b.md'].forEach((note) => put(note));
  const one = await workspace(path.join('work', 'one'), [at('work'), at('work', 'beside'), at('work', 'one', 'inner')]);
  const ids = { one: main(one).vaultId, beside: sourceOf(one, 'beside').vaultId, inner: sourceOf(one, 'inner').vaultId };
  await keep(ids.one, 'm.md');
  await keep(ids.beside, 'b.md');
  await keep(ids.inner, 'i.md');
  return { one, ids };
}

const reads = (ids: Readonly<Record<'one' | 'beside' | 'inner', string>>): Record<string, string | null> => ({ one: access(ids.one, 'm.md'), deep: access(ids.one, 'deep/d.md'), beside: access(ids.beside, 'b.md'), inner: access(ids.inner, 'i.md') });

describe.each(MARKS)('a folder closed as $mark by a rule of the folder around it', ({ state, reads: closed }) => {
  it.each([
    { rule: 'work/one', trips: ['one'], stays: ['one', 'deep', 'inner'] },
    { rule: 'work/one/deep', trips: ['one'], stays: ['deep'] },
    { rule: 'work/one/inner', trips: ['one'], stays: ['inner'] },
    { rule: 'work/beside', trips: ['one', 'beside'], stays: ['beside'] },
  ])('$rule holds after $trips moved and the main folder was located', async ({ rule, trips, stays }) => {
    const { one, ids } = await nested();
    mark(one, rule, state);
    const before = reads(ids);
    expect(stays.map((name) => before[name])).toEqual(stays.map(() => closed));
    dir('job');
    trips.forEach((name) => fs.renameSync(at('work', name), at('job', name)));
    await show(one, main(one).name, at('job', 'one'));

    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(main(one)).toMatchObject({ vaultId: ids.one, path: at('job', 'one') });
    expect(sourceOf(one, 'beside')).toMatchObject({ vaultId: ids.beside, exists: true });
    expect(reads(ids)).toEqual(before);
    start();
    expect(reads(ids)).toEqual(before);
  });

  it('stays closed when the folder around it moved as a whole', async () => {
    const { one, ids } = await nested();
    mark(one, 'work/one', state);
    const before = reads(ids);
    fs.renameSync(at('work'), at('job'));
    await show(one, main(one).name, at('job', 'one'));
    await show(one, 'beside', at('job', 'beside'));
    expect(reads(ids)).toEqual(before);
  });

  it('stays closed when another folder is used in its place', async () => {
    const { one, ids } = await nested();
    mark(one, 'work/beside', state);
    fs.renameSync(at('work', 'beside'), at('gone'));
    put('other/o.md');
    answer(0);
    await show(one, 'beside', at('other'));
    expect(sourceOf(one, 'beside').vaultId).not.toBe(ids.beside);
    expect(access(sourceOf(one, 'beside').vaultId, 'o.md')).toBe(closed);
  });

  it('is closed in a second workspace that is opened later', async () => {
    const { one, ids } = await nested();
    const two = await workspace('two', [at('work'), at('work', 'one')]);
    mark(two, 'work/one', state);
    fs.renameSync(at('work', 'one'), at('single'));
    await show(one, main(one).name, at('single'));
    manager.switchTo(two);
    expect(access(ids.one, 'm.md')).toBe(closed);
  });
});

describe('a read only folder', () => {
  const writes = async (vaultId: string, note: string): Promise<boolean> => vaults.writeFile(note, '# New', vaultId).then(() => true, () => false);

  it.each([
    { readOnly: 'work', trips: ['one', 'beside'] },
    { readOnly: 'beside', trips: ['one', 'beside'] },
    { readOnly: 'inner', trips: ['one'] },
  ])('$readOnly leaves every folder as writable as it was after $trips moved', async ({ readOnly, trips }) => {
    const { one, ids } = await nested();
    manager.setReadOnly(one, readOnly, true);
    const writable = async (): Promise<boolean[]> => [await writes(ids.one, 'm.md'), await writes(ids.beside, 'b.md'), await writes(ids.inner, 'i.md')];
    const before = await writable();
    dir('job');
    trips.forEach((name) => fs.renameSync(at('work', name), at('job', name)));
    await show(one, main(one).name, at('job', 'one'));
    expect(main(one).path).toBe(at('job', 'one'));
    expect(await writable()).toEqual(before);
  });
});

describe('where a folder would be more open', () => {
  it.each(MARKS)('because the project around the notes folder closed it as $mark, nothing changes', async ({ state, reads: closed }) => {
    put('P/Notes/Secret/s.md');
    const project = await workspace('P');
    const notes = manager.setNotesFolder(at('P', 'Notes')).notes!.sources[0]!;
    mark(project, 'main/Notes/Secret', state);
    expect(access(notes.vaultId, 'Secret/s.md')).toBe(closed);
    await keep(notes.vaultId, 'Secret/s.md');
    fs.renameSync(at('P', 'Notes'), at('Notes'));
    vi.mocked(dialog.showOpenDialog).mockResolvedValueOnce({ canceled: false, filePaths: [at('Notes')] });
    await manager.locate(manager.state().notes!.id, notes.vaultId);
    expect(said().message).toContain('Nothing was changed');
    expect(manager.state().notes!.sources[0]!.path).toBe(at('P', 'Notes'));
    expect(access(notes.vaultId, 'Secret/s.md')).not.toBe('open');
  });

  const texts = (): string[] => [at('userData', 'workspace-config.json'), at('one', '.drey', 'workspace.md')].map((file) => fs.readFileSync(file, 'utf8'));

  it.each(['/hidden/app', 'hidden', '/hidden/app/deep/**'])('by the Never read entry %s, nothing changes and Drey says why', async (entry) => {
    put('hidden/app/a.md');
    put('hidden/app/deep/d.md');
    dir('one');
    const one = await workspace('one', [tmp, at('hidden', 'app')]);
    manager.update(one, { deny: [entry] });
    const { vaultId } = sourceOf(one, 'app');
    await keep(vaultId, 'a.md');
    fs.renameSync(at('hidden', 'app'), at('app'));
    const before = texts();
    await show(one, 'app', at('app'));
    expect(said()).toMatchObject({ type: 'warning', message: expect.stringContaining('Nothing was changed') as string, detail: expect.stringContaining('Never read') as string });
    expect(texts()).toEqual(before);
    expect(sourceOf(one, 'app')).toMatchObject({ vaultId, path: at('hidden', 'app') });

    // Closed by a rule of its own, it may move.
    mark(one, 'app', 'none', 'sources');
    await show(one, 'app', at('app'));
    expect(sourceOf(one, 'app')).toMatchObject({ vaultId, path: at('app') });
    expect(access(vaultId, 'a.md')).toBe('none');
  });

  it('by a Never read entry of a folder around it that is known by another name, nothing changes', async () => {
    put('hidden/app/a.md');
    fs.symlinkSync(tmp, at('door'), 'junction');
    const one = await workspace('one', [at('door'), at('hidden', 'app')]);
    manager.update(one, { deny: ['/hidden/app/deep/**'] });
    const { vaultId } = sourceOf(one, 'app');
    await keep(vaultId, 'a.md');
    fs.renameSync(at('hidden', 'app'), at('app'));
    await show(one, 'app', at('app'));
    expect(said().message).toContain('Nothing was changed');
    expect(sourceOf(one, 'app')).toMatchObject({ vaultId, path: at('hidden', 'app') });
  });

  it('because a workspace around it cannot be read, nothing changes', async () => {
    put('hidden/app/a.md');
    dir('one');
    const one = await workspace('one', [at('hidden', 'app')]);
    const two = await workspace('two', [at('hidden')]);
    const { vaultId } = sourceOf(one, 'app');
    await keep(vaultId, 'a.md');
    const file = at('two', '.drey', 'workspace.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^---\r?\n/, '---\npia: [broken\n'));
    expect(access(vaultId, 'a.md')).toBe('none');
    fs.renameSync(at('hidden', 'app'), at('app'));
    const before = texts();
    await show(one, 'app', at('app'));
    expect(said()).toMatchObject({ type: 'warning' });
    expect(texts()).toEqual(before);
    expect(two).not.toBe(one);
  });

  it('because the mark cannot be written, the mark written before it is taken back', async () => {
    const { one, ids } = await nested();
    const two = await workspace('two', [at('work'), at('work', 'one')]);
    mark(one, 'work/one', 'none');
    mark(two, 'work/one', 'none');
    fs.renameSync(at('work', 'one'), at('single'));
    const file = at('single', '.drey', 'workspace.md');
    const before = fs.readFileSync(file, 'utf8');
    fs.rmSync(at('two', '.drey', 'workspace.md'));
    fs.mkdirSync(at('two', '.drey', 'workspace.md'));
    await show(one, main(one).name, at('single'));
    expect(said()).toMatchObject({ type: 'warning' });
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    expect(main(one)).toMatchObject({ vaultId: ids.one, path: at('work', 'one') });
  });
});
