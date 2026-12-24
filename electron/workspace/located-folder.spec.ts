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
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

/** Whether the folder the owner shows is the one that is gone: what Drey decides itself, and what it asks. */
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


const GONE = ['a.md', 'b.md', 'c.md', 'README.md'];
const asked = (): Electron.MessageBoxOptions => vi.mocked(dialog.showMessageBox).mock.lastCall![0] as unknown as Electron.MessageBoxOptions;

/** The workspace `one` with the folder `docs`, whose notes Drey knows, moved to `papers` by another program. */
async function moved(known: readonly string[] = GONE): Promise<{ one: string; vaultId: string }> {
  GONE.forEach((note) => put(`docs/${note}`));
  const one = await workspace('one', [at('docs')]);
  const { vaultId } = sourceOf(one, 'docs');
  for (const note of known) {
    await keep(vaultId, note);
  }
  fs.renameSync(at('docs'), at('papers'));
  return { one, vaultId };
}

describe('the notes of a folder', () => {
  it('that many folders have do not make another one the same', async () => {
    const { one, vaultId } = await moved();
    put('other/README.md');
    answer(1);
    await show(one, 'docs', at('other'));
    expect(asked().buttons).toEqual(['Use as another folder', 'Cancel']);
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, path: at('docs') });
  });

  it('make it the same by a clear share; by a few of them the owner says', async () => {
    const { one, vaultId } = await moved();
    put('other/a.md');
    answer(2);
    await show(one, 'docs', at('other'));
    expect(asked().buttons).toEqual(['It is the same folder', 'Use as another folder', 'Cancel']);
    fs.rmSync(at('papers', 'c.md'));
    await show(one, 'docs', at('papers'));
    expect(dialog.showMessageBox).toHaveBeenCalledOnce();
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, path: at('papers') });
  });

  it.each([[[]], [['README.md']]])('when Drey knows only %j, the owner says whether it is the same', async (known) => {
    const { one, vaultId } = await moved(known);
    answer(0);
    await show(one, 'docs', at('papers'));
    expect(asked().detail).toContain('no earlier versions');
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, path: at('papers') });
  });
});

describe('a wrong folder shown first', () => {
  it('and used as another one: the right one takes the id along, also after a restart', async () => {
    const { one, vaultId } = await moved();
    put('other/z.md');
    answer(0);
    await show(one, 'docs', at('other'));
    await keep(sourceOf(one, 'docs').vaultId, 'z.md');
    expect(sourceOf(one, 'docs').vaultId).not.toBe(vaultId);
    start();
    await show(one, 'docs', at('papers'));
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, path: at('papers') });
    expect(dialog.showMessageBox).toHaveBeenCalledOnce();
  });

  it('and taken for the same one: the id leaves it again, and what lies in it stays', async () => {
    const { one, vaultId } = await moved(['a.md', 'b.md', 'c.md']);
    put('other/a.md');
    dir('other', 'inner');
    answer(0);
    await show(one, 'docs', at('other'));
    expect(sourceOf(one, 'docs').vaultId).toBe(vaultId);
    await manager.addSource(one, at('other', 'inner'));
    const inner = sourceOf(one, 'inner');
    fs.rmSync(at('other', 'a.md'));
    await show(one, 'docs', at('papers'));
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, path: at('papers') });
    expect(sourceOf(one, 'inner')).toMatchObject({ vaultId: inner.vaultId, path: at('other', 'inner') });
  });
});

describe('a repository', () => {
  const git = (folder: string, config: string): void => put(`${folder}/.git/config`, config);
  const remote = (url: string): string => `[remote "origin"]\n\turl = ${url}\n`;

  async function repository(moves: string): Promise<{ one: string; vaultId: string }> {
    put('app/a.md');
    git('app', remote('https://example.org/x/app.git'));
    const one = await workspace('one', [at('app')]);
    const file = at('one', '.drey', 'workspace.md');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/(\n\s+path: \.\.\/app)/, '$1\n    url: https://example.org/x/app'));
    start();
    const { vaultId } = sourceOf(one, 'app');
    await keep(vaultId, 'a.md');
    fs.renameSync(at('app'), at('moved'));
    git('moved', moves);
    return { one, vaultId };
  }

  it('is the same one whichever way its address is written', async () => {
    const { one, vaultId } = await repository(remote('git@example.org:x/app.git'));
    await show(one, 'app', at('moved'));
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(sourceOf(one, 'app')).toMatchObject({ vaultId, path: at('moved') });
  });

  it('with another address and the known notes may be the same: the owner says so and it keeps its id', async () => {
    const { one, vaultId } = await repository(remote('https://new-host.org/x/app.git'));
    answer(0);
    await show(one, 'app', at('moved'));
    expect(asked()).toMatchObject({ buttons: ['It is the same folder', 'Use as another folder', 'Cancel'] });
    expect(sourceOf(one, 'app')).toMatchObject({ vaultId, path: at('moved') });
  });

  it('is not known by the address of a submodule in it', async () => {
    const { one } = await repository(`${remote('https://example.org/x/fork.git')}[submodule "lib"]\n\turl = https://example.org/x/app.git\n`);
    answer(2);
    await show(one, 'app', at('moved'));
    expect(dialog.showMessageBox).toHaveBeenCalledOnce();
  });
});

describe('a folder that was never on this computer', () => {
  /** `one` as another computer wrote it, with the source `docs` that is not here; `there` runs before Drey reads it. */
  async function shared(entry = '', there = (): void => undefined): Promise<string> {
    put('one/.drey/workspace.md', `---\nid: one\nname: One\nfolders:\n  docs:\n    path: ../docs\n${entry}---\n`);
    there();
    const opened = await manager.openFolder(at('one'));
    expect(opened).toEqual({ ok: true, id: 'one' });
    return 'one';
  }

  it('is taken without a question, also after a restart, and has one id from then on', async () => {
    const one = await shared();
    const { vaultId } = sourceOf(one, 'docs');
    start();
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, exists: false });
    put('mine/a.md');
    await show(one, 'docs', at('mine'));
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    const found = sourceOf(one, 'docs');
    expect(found).toMatchObject({ path: at('mine'), exists: true });
    start();
    expect(sourceOf(one, 'docs').vaultId).toBe(found.vaultId);
  });

  it('is asked about once it was here, although no versions are kept', async () => {
    const one = await shared('', () => put('docs/a.md'));
    fs.renameSync(at('docs'), at('mine'));
    answer(0);
    const { vaultId } = sourceOf(one, 'docs');
    await show(one, 'docs', at('mine'));
    expect(asked().buttons).toContain('It is the same folder');
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId, path: at('mine') });
  });

  it('is asked about when its repository has another address', async () => {
    const one = await shared('    url: https://example.org/x/docs\n');
    put('fork/.git/config', '[remote "origin"]\n\turl = https://example.org/x/fork\n');
    answer(2);
    await show(one, 'docs', at('fork'));
    expect(dialog.showMessageBox).toHaveBeenCalledOnce();
    expect(sourceOf(one, 'docs').exists).toBe(false);
  });

  it('is not tied to a place beside the main folder when that moves', async () => {
    const one = await shared();
    fs.mkdirSync(at('job'));
    fs.renameSync(at('one'), at('job', 'one'));
    await show(one, 'One', at('job', 'one'));
    expect(sourceOf(one, 'docs')).toMatchObject({ path: at('job', 'docs'), located: false });
  });
});

describe('a folder that is known already', () => {
  it('is that one through a link to it too', async () => {
    const one = await workspace('one', [dir('docs'), dir('other')]);
    const other = sourceOf(one, 'other');
    fs.rmdirSync(at('docs'));
    fs.symlinkSync(at('other'), at('link'), 'junction');
    await show(one, 'docs', at('link'));
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
    expect(sourceOf(one, 'docs')).toMatchObject({ vaultId: other.vaultId, path: at('other') });
  });
});

describe('beside a main folder that moved', () => {
  /** `work/one` with the folder `beside`, whose note `b.md` is known; both gone, and `job/one` shown. */
  async function besideMoved(then: () => void): Promise<{ one: string; vaultId: string }> {
    put('work/beside/b.md');
    const one = await workspace(path.join('work', 'one'), [at('work', 'beside')]);
    // Opened from its file, it is found by the place beside the main folder alone.
    manager.forget(one);
    await manager.openFolder(at('work', 'one'));
    const { vaultId } = sourceOf(one, 'beside');
    await keep(vaultId, 'b.md');
    dir('job');
    fs.renameSync(at('work', 'one'), at('job', 'one'));
    then();
    await show(one, manager.state().workspaces[0]!.sources[0]!.name, at('job', 'one'));
    return { one, vaultId };
  }

  it('a missing folder keeps its old place and its id, and is found by them afterwards', async () => {
    const { one, vaultId } = await besideMoved(() => fs.renameSync(at('work', 'beside'), at('later')));
    expect(sourceOf(one, 'beside')).toMatchObject({ vaultId, path: at('work', 'beside'), exists: false });
    await show(one, 'beside', at('later'));
    expect(sourceOf(one, 'beside')).toMatchObject({ vaultId, path: at('later'), exists: true });
    expect(dialog.showMessageBox).not.toHaveBeenCalled();
  });

  it('an unrelated folder of the same name does not get the id', async () => {
    const { one, vaultId } = await besideMoved(() => {
      fs.renameSync(at('work', 'beside'), at('later'));
      put('job/beside/else.md');
    });
    expect(sourceOf(one, 'beside')).toMatchObject({ vaultId, path: at('work', 'beside'), exists: false });
  });

  it('the folder that went along does', async () => {
    const { one, vaultId } = await besideMoved(() => fs.renameSync(at('work', 'beside'), at('job', 'beside')));
    expect(sourceOf(one, 'beside')).toMatchObject({ vaultId, path: at('job', 'beside'), exists: true });
  });
});
