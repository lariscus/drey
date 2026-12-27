import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: {},
  shell: {},
  BrowserWindow: { getAllWindows: () => [] },
}));

import { decideAccess, vaultAccessOf } from '../../shared/vault-tools';
import type { AppConfigStore } from '../app-config';
import { DailyNoteManager } from '../daily-note';
import { workspaceRepositories } from '../repo-tools';
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

let tmp = '';
let vaults: VaultManager;
let workspaces: WorkspaceManager;

const at = (...parts: string[]): string => path.join(tmp, ...parts);
const configFile = (): string => at('userData', 'workspace-config.json');

function write(file: string, text = '# note\n'): void {
  fs.mkdirSync(path.dirname(at(file)), { recursive: true });
  fs.writeFileSync(at(file), text);
}

async function project(name: string, folder = name): Promise<string> {
  fs.mkdirSync(at(folder), { recursive: true });
  const made = await workspaces.create({ name, mainFolder: at(folder), existingFolder: true, folders: [], readOnlyFolders: [] });
  if (!made.ok) {
    throw new Error(made.error);
  }
  return made.id;
}

const visible = (): string[] => vaults.listVaults().map((vault) => path.relative(tmp, vault.path).replace(/\\/g, '/'));
const idOf = (folder: string): string => vaults.listAllVaults().find((vault) => vault.path === at(folder))!.id;
const notesIn = async (folder: string): Promise<string[]> => [...(await vaults.searchableNotes(idOf(folder))).paths].sort();
const read = (folder: string, file: string): string | null => decideAccess(vaultAccessOf(vaults.listWorkspaces(), false), idOf(folder), file);

beforeEach(async () => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-notes-')));
  electronMock.userData = at('userData');
  fs.mkdirSync(electronMock.userData);
  vaults = new VaultManager();
  workspaces = new WorkspaceManager(vaults, configFile());
  workspaces.useDeviceNoteFolders(() => ({ daily: 'daily', templates: 'templates', prompts: 'prompts' }));
});

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('the notes folder', () => {
  it('stands beside whichever project is open and brings no other one', async () => {
    const [a, b] = [await project('A'), await project('B')];
    write('N/x.md');
    const state = workspaces.setNotesFolder(at('N'));
    expect(state.workspaces.map(({ id }) => id)).toEqual([a, b]);
    expect(state.notes).toMatchObject({ mainFolder: at('N'), notes: 'only' });
    expect(visible()).toEqual(['A', 'N']);
    workspaces.switchTo(b);
    expect(visible()).toEqual(['B', 'N']);
    expect(vaults.listVaults().map(({ notes }) => notes)).toEqual([undefined, true]);
    expect(vaults.getActiveVaultId()).toBe(idOf('B'));
  });

  it('is kept for the next start, is never opened as a project, and goes without a trace in the list', async () => {
    const a = await project('A');
    fs.mkdirSync(at('N'));
    const notes = workspaces.setNotesFolder(at('N')).notes!.id;
    const again = new WorkspaceManager(new VaultManager(), configFile());
    again.start();
    expect(again.state().notes?.id).toBe(notes);
    expect(() => again.switchTo(notes)).toThrow('Unknown workspace');
    expect(again.forget(a)).toMatchObject({ activeId: null, workspaces: [] });
    expect(workspaces.setNotesFolder(null).notes).toBeUndefined();
    expect(JSON.parse(fs.readFileSync(configFile(), 'utf8'))).toMatchObject({ workspaces: [{ id: a }] });
    expect(fs.readFileSync(configFile(), 'utf8')).not.toMatch(/notesWorkspaceId|notesOnly/);
  });

  it('loads a file from before it unchanged', async () => {
    const [a, b] = [await project('A'), await project('B')];
    const before = fs.readFileSync(configFile(), 'utf8');
    const manager = new WorkspaceManager(new VaultManager(), configFile());
    manager.start();
    expect(manager.state()).toMatchObject({ activeId: a, workspaces: [{ id: a }, { id: b }] });
    expect(manager.state().notes).toBeUndefined();
    expect(fs.readFileSync(configFile(), 'utf8')).toBe(before);
  });

  it('may be a project too: that stays one, and forgetting it leaves the notes', async () => {
    await project('A');
    const b = await project('B');
    expect(workspaces.setNotesFolder(at('B'))).toMatchObject({ notes: { id: b, notes: 'also' }, workspaces: [{}, { id: b }] });
    workspaces.switchTo(b);
    expect(visible()).toEqual(['B']);
    expect(vaults.listVaults()[0]).toMatchObject({ active: true, notes: true, kind: 'main' });
    expect(workspaces.forget(b)).toMatchObject({ notes: { id: b, notes: 'only' } });
    expect(visible()).toEqual(['A', 'B']);
    await expect(workspaces.openFolder(at('B'))).resolves.toEqual({ ok: true, id: b });
    expect(workspaces.state().notes?.notes).toBe('also');
  });

  it('shows and searches every note once where folders lie in each other', async () => {
    const a = await project('A');
    await project('P', 'A/notes/p');
    ['A/a.md', 'A/notes/n.md', 'A/notes/p/p.md'].forEach((file) => write(file));
    workspaces.setNotesFolder(at('A/notes'));
    expect(await notesIn('A')).not.toContain('notes/n.md');
    expect(await notesIn('A')).toContain('a.md');
    // P is no open project, so nothing of it is seen through the notes.
    expect(await notesIn('A/notes')).toEqual(['n.md']);
    expect(read('A/notes', 'p/p.md')).toBe('none');
    await workspaces.addSource(a, at('A/notes'));
    expect(visible()).toEqual(['A', 'A/notes']);
  });

  it('refuses only what cannot work, and says why', async () => {
    expect(() => workspaces.setNotesFolder(at('N'))).toThrow('Create a workspace first');
    const a = await project('A');
    fs.mkdirSync(at('R/deep'), { recursive: true });
    await workspaces.addSource(a, at('R'), true);
    expect(() => workspaces.setNotesFolder(at('gone'))).toThrow('does not exist');
    expect(() => workspaces.setNotesFolder(at('R/deep'))).toThrow('"R" is read only in the workspace "A"');
    workspaces.setReadOnly(a, 'R', false);
    workspaces.setNotesFolder(at('R/deep'));
    expect(() => workspaces.setReadOnly(a, 'R', true)).toThrow('so it cannot be read only');
    fs.cpSync(at('A/.drey'), at('copy/.drey'), { recursive: true });
    expect(() => workspaces.setNotesFolder(at('copy'))).toThrow('which lies in');
  });
});

describe('the marks around the notes folder', () => {
  it('hold with every project open, whichever workspace wrote them', async () => {
    const [a, b] = [await project('A'), await project('B')];
    ['N/diary', 'N/work'].forEach((folder) => fs.mkdirSync(at(folder), { recursive: true }));
    await workspaces.addSource(a, at('N'));
    workspaces.update(a, { piaChange: { op: 'set', list: 'folders', key: 'N/work', state: 'none' } });
    const notes = workspaces.setNotesFolder(at('N')).notes!.id;
    workspaces.update(notes, { piaChange: { op: 'set', list: 'folders', key: 'main/diary', state: 'local' } });
    for (const open of [a, b, a]) {
      workspaces.switchTo(open);
      expect([read('N', 'work/x.md'), read('N', 'diary/x.md'), read('N', 'x.md')]).toEqual(['none', 'local', 'open']);
    }
  });

  it('hold for the repository tools too', async () => {
    const a = await project('A');
    fs.mkdirSync(at('repo/.git'), { recursive: true });
    fs.mkdirSync(at('repo/notes/diary'), { recursive: true });
    await workspaces.addSource(a, at('repo'));
    const notes = workspaces.setNotesFolder(at('repo/notes')).notes!.id;
    workspaces.update(notes, { piaChange: { op: 'set', list: 'folders', key: 'main/diary', state: 'none' } });
    const [repo] = workspaceRepositories(workspaces);
    expect(repo?.access?.pia.folders).toMatchObject({ 'repo/notes/diary': 'none' });
  });
});

describe('daily notes', () => {
  const config = { get: () => ({ daily: { dir: 'journal' }, templates: { dir: 'templates' } }) } as unknown as AppConfigStore;
  const daily = (): DailyNoteManager => new DailyNoteManager(vaults, config, undefined, () => workspaces.dailyNotesHome());

  it('go to the notes folder once it is chosen; those in a project stay where they are', async () => {
    await project('A');
    write('A/journal/2026/09/2026-09-05.md', 'old\n');
    write('N/templates/daily.md', 'mine {{date}}\n');
    workspaces.setNotesFolder(at('N'));
    const made = await daily().ensureNote('2026-09-05');
    expect(made).toEqual({ vaultId: idOf('N'), path: 'daily/2026/09/2026-09-05.md', created: true });
    expect(fs.readFileSync(at('N', made.path), 'utf8')).toBe('mine 2026-09-05\n');
    expect(fs.readFileSync(at('A/journal/2026/09/2026-09-05.md'), 'utf8')).toBe('old\n');
    expect(fs.existsSync(at('A/journal/2026/09/2026-09-06.md'))).toBe(false);
  });

  it('tell the window where the notes folder keeps them and its templates', async () => {
    await project('A');
    write('N/.drey/workspace.md', '---\nformat: 1\nname: N\ndaily: diary\ntemplates: patterns\n---\n');
    workspaces.setNotesFolder(at('N'));
    vaults.useNotesHome(() => workspaces.dailyNotesHome());
    expect(vaults.listVaults().map(({ dailyDir, templatesDir }) => [dailyDir, templatesDir])).toEqual([[undefined, undefined], ['diary', 'patterns']]);
  });

  it('are not written elsewhere while the notes folder is away', async () => {
    await project('A');
    fs.mkdirSync(at('N'));
    workspaces.setNotesFolder(at('N'));
    fs.rmSync(at('N'), { recursive: true });
    await expect(daily().ensureNote('2026-09-05')).rejects.toThrow('The folder is not there');
    expect(fs.existsSync(at('A/journal'))).toBe(false);
  });

  it('go there from the daily folder of any project; the notes folder and other folders keep theirs', async () => {
    workspaces.update(await project('A'), { dailyFolder: 'log' });
    await project('B');
    fs.mkdirSync(at('N'));
    const elsewhere = (folder: string, file: string) => workspaces.dayNoteElsewhere({ vaultId: idOf(folder), path: file });
    expect(elsewhere('B', 'daily/2026/09/2026-09-05.md')).toBeNull();
    workspaces.setNotesFolder(at('N'));
    const there = { vaultId: idOf('N'), path: 'daily/2026/09/2026-09-05.md' };
    expect(elsewhere('B', 'daily/2026/09/2026-09-05.md')).toEqual(there);
    expect(elsewhere('A', 'log/2026-09-05.md')).toEqual(there);
    expect(elsewhere('A', 'daily/2026-09-05.md')).toBeNull();
    expect(elsewhere('N', 'daily/2026-09-05.md')).toBeNull();
  });

  it('stay in the open project while none is chosen', async () => {
    await project('A');
    await expect(daily().ensureNote('2026-09-05')).resolves.toMatchObject({ vaultId: idOf('A'), path: 'journal/2026/09/2026-09-05.md' });
  });
});
