import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Stand-ins for the Electron APIs the managers touch; reset per test. */
const electronMock = vi.hoisted(() => ({
  userData: '',
  showOpenDialog: vi.fn(),
}));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: electronMock.showOpenDialog, showMessageBox: () => Promise.resolve({ response: 0 }) },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn(() => Promise.resolve('')) },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { PIA_ACCESS_INITIAL } from '../../packages/workspace/src/index';
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

let tmp = '';

function dir(...parts: string[]): string {
  const at = path.join(tmp, ...parts);
  fs.mkdirSync(at, { recursive: true });
  return at;
}

/** A folder Drey sees as a Git working tree (a `.git` entry is enough for the seeing). */
function gitDir(...parts: string[]): string {
  const at = dir(...parts);
  fs.mkdirSync(path.join(at, '.git'));
  return at;
}

const configFile = (): string => path.join(electronMock.userData, 'workspace-config.json');

/** Two plain vaults, `notes` (active) and `tickets`, as ADR-0051 registered them. */
function plainVaults(): VaultManager {
  const notes = dir('notes');
  const tickets = dir('tickets');
  fs.writeFileSync(
    path.join(electronMock.userData, 'vault-config.json'),
    JSON.stringify({
      version: 2,
      vaults: [
        { id: 'vnotes00001', name: 'Notes', path: notes },
        { id: 'vtickets001', name: 'Tickets', path: tickets },
      ],
      activeVaultId: 'vnotes00001',
    }),
  );
  return new VaultManager();
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-workspace-'));
  electronMock.userData = dir('userData');
  electronMock.showOpenDialog.mockReset();
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('WorkspaceManager', () => {
  /** The first workspace, made by hand on a device with plain vaults (no conversion). */
  async function firstWorkspace(workspaces: WorkspaceManager, name = 'Notes', folder = path.join(tmp, 'notes')): Promise<string> {
    const result = await workspaces.create({ name, color: '#8ecbef', mainFolder: folder, folders: [], readOnlyFolders: [] });
    if (!result.ok) {
      throw new Error(result.error);
    }
    return result.id;
  }

  it('leaves plain vaults alone and converts nothing', () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    workspaces.start();
    expect(workspaces.state()).toMatchObject({ enabled: false, workspaces: [], activeId: null });
    expect(vaults.listVaults().map((v) => v.name)).toEqual(['Notes', 'Tickets']);
    expect(fs.existsSync(path.join(tmp, 'notes', '.drey'))).toBe(false);
  });

  it('has the folder of a new workspace prepared before the workspace is there, and reports a refusal instead of making it', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    workspaces.start();
    const seen: string[] = [];
    const letGo = workspaces.prepareWith((folder) => {
      seen.push(folder);
      expect(fs.existsSync(folder)).toBe(true);
      return fs.existsSync(path.join(folder, '.drey', 'workspace.md')) ? Promise.reject(new Error('too late')) : Promise.reject(new Error('The rule could not be written.'));
    });
    const folder = path.join(tmp, 'made');
    const request = { name: 'Made', color: '#8ecbef' as const, mainFolder: folder, folders: [], readOnlyFolders: [] };

    expect(await workspaces.create(request)).toEqual({ ok: false, error: 'The rule could not be written.' });
    expect(seen).toEqual([folder]);
    expect(workspaces.state().workspaces).toEqual([]);
    expect(fs.existsSync(path.join(folder, '.drey', 'workspace.md'))).toBe(false);

    letGo();
    expect(await workspaces.create(request)).toMatchObject({ ok: true });
    expect(seen).toEqual([folder]);
  });

  it('says who makes the workspace, and takes no word for it from the request', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    workspaces.start();
    const told: unknown[] = [];
    workspaces.prepareWith((_, made) => Promise.resolve(void told.push(made)));
    const request = (name: string) => ({ name, color: '#8ecbef' as const, mainFolder: path.join(tmp, name), folders: [], readOnlyFolders: [] });

    await workspaces.create({ ...request('Given'), byNewPlugin: true } as never);
    await workspaces.create(request('Revisit'), { byNewPlugin: true });
    expect(told).toEqual([{ byNewPlugin: false }, { byNewPlugin: true }]);
  });

  it('starts the workspaces with the first New workspace…; the plain vaults are not carried over', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    const id = await firstWorkspace(workspaces);
    expect(id).toBe('notes');
    expect(workspaces.state().enabled).toBe(true);
    expect(vaults.listVaults().map((v) => [v.name, v.kind, v.active])).toEqual([['Notes', 'main', true]]);
    expect(vaults.listAllVaults().map((v) => v.name)).toEqual(['Notes']);
    expect(fs.existsSync(path.join(tmp, 'tickets', '.drey'))).toBe(false);
  });

  it('creates a workspace with a repository and a read-only reference folder', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    await firstWorkspace(workspaces);
    const repo = gitDir('code', 'lariscus');
    const archive = dir('archive');
    const result = await workspaces.create({
      name: 'Lariscus',
      color: '#93c47f',
      mainFolder: path.join(tmp, 'lariscus-notes'),
      folders: [repo],
      readOnlyFolders: [archive],
    });
    expect(result).toEqual({ ok: true, id: 'lariscus' });
    workspaces.switchTo('lariscus');
    const shown = vaults.listVaults();
    expect(shown.map((v) => [v.name, v.kind])).toEqual([
      ['Lariscus', 'main'],
      ['lariscus', 'repository'],
      ['archive', 'reference'],
    ]);
    const reference = shown[2];
    await expect(vaults.writeFile('x.md', 'no', reference.id)).rejects.toThrow('is read only');
    await expect(vaults.writeFile('x.md', 'yes', shown[1].id)).resolves.toBeGreaterThan(0);
    const definition = fs.readFileSync(path.join(tmp, 'lariscus-notes', '.drey', 'workspace.md'), 'utf8');
    expect(definition).toContain('path: ../code/lariscus');
    expect(definition).toContain('path: ../archive');
    expect(definition).not.toContain(tmp.replace(/\\/g, '/'));
  });

  it('refuses a second workspace in a folder that already holds one', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    await firstWorkspace(workspaces);
    const again = await workspaces.create({ name: 'Other', color: '', mainFolder: path.join(tmp, 'notes'), folders: [], readOnlyFolders: [] });
    expect(again).toMatchObject({ ok: false, existing: { id: 'notes', name: 'Notes' } });
  });

  it('keeps a located path per device and never writes it into the definition', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    await firstWorkspace(workspaces);
    await workspaces.addSource('notes', path.join(tmp, 'gone'));
    const gone = workspaces.state().workspaces[0].sources[1];
    expect(gone).toMatchObject({ name: 'gone', exists: false });
    const found = dir('elsewhere', 'gone');
    electronMock.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [found] });
    const state = await workspaces.locate('notes', gone.vaultId);
    expect(state.workspaces[0].sources[1]).toMatchObject({ exists: true, located: true });
    expect(fs.readFileSync(path.join(tmp, 'notes', '.drey', 'workspace.md'), 'utf8')).toContain('path: ../gone');
  });

  it('adds a folder found elsewhere to the active workspace as a repository', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    await firstWorkspace(workspaces);
    const found = gitDir('found', 'repo');
    const registration = await workspaces.registerAsRepository(found);
    expect(registration.path).toBe(found);
    expect(vaults.listVaults().map((v) => v.kind)).toEqual(['main', 'repository']);
  });

  it('makes the main folder under New workspaces in when none is given (req-508)', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    workspaces.setNewWorkspacesIn(path.join(tmp, 'Drey'));
    const result = await workspaces.create({ name: 'Lariscus: web', icon: '🐿️', purpose: 'Planning.', folders: [], readOnlyFolders: [] });
    expect(result).toEqual({ ok: true, id: 'lariscus-web' });
    const view = workspaces.state().workspaces[0];
    expect(view.mainFolder).toBe(path.join(tmp, 'Drey', 'Lariscus web'));
    expect(view).toMatchObject({ icon: '🐿️', purpose: 'Planning.', definitionIn: 'main' });
    expect(view.color).not.toBe('');
    const again = await workspaces.create({ name: 'Lariscus: web', folders: [], readOnlyFolders: [] });
    expect(again).toEqual({ ok: true, id: 'lariscus-web-2' });
    expect(workspaces.state().workspaces[1].mainFolder).toBe(path.join(tmp, 'Drey', 'Lariscus web 2'));
    fs.writeFileSync(path.join(tmp, 'Drey', 'Other'), 'x');
    expect(workspaces.defaultMainFolder('Other')).toBe(path.join(tmp, 'Drey', 'Other 2'));
  });

  it('refuses a new folder at a Location that is not empty (req-535)', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    const taken = dir('projects', 'Lariscus');
    fs.writeFileSync(path.join(taken, 'readme.md'), 'x');
    const result = await workspaces.create({ name: 'Lariscus', mainFolder: taken, folders: [], readOnlyFolders: [] });
    expect(result).toEqual({ ok: false, error: 'This folder is not empty.' });
    expect(fs.existsSync(path.join(taken, '.drey'))).toBe(false);
  });

  it('takes an existing repository as the main folder: nothing cloned, nothing written into its git (req-535), the folder is the crew repository too (req-646)', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    const repo = dir('projects', 'Drey');
    fs.mkdirSync(path.join(repo, '.git', 'info'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'README.md'), 'x');
    expect(workspaces.inspectFolder(repo)).toEqual({ exists: true, empty: false, repository: true });
    const result = await workspaces.create({
      name: 'Drey',
      mainFolder: repo,
      existingFolder: true,
      url: 'https://example.invalid/ignored.git',
      folders: [],
      readOnlyFolders: [],
    });
    expect(result).toEqual({ ok: true, id: 'drey' });
    const view = workspaces.state().workspaces[0];
    expect(view.mainFolder).toBe(repo);
    expect(view.sources.map((s) => [s.kind, s.name, s.path])).toEqual([
      ['main', 'Drey', repo],
      ['repository', 'drey', repo],
    ]);
    expect(fs.readFileSync(path.join(repo, '.drey', 'workspace.md'), 'utf8')).toMatch(/drey[\s\S]*path: \./);
    expect(vaults.listVaults().map((v) => v.path)).toEqual([repo]);
    expect(vaults.listWorkspaces()[0].sources.filter((s) => s.kind === 'repository').map((s) => s.path)).toEqual([repo]);
    expect(fs.readdirSync(path.join(repo, '.git', 'info'))).toEqual([]);
    expect(fs.existsSync(path.join(repo, '.drey', '.gitignore'))).toBe(false);
    expect(workspaces.inspectFolder(repo).workspace).toEqual({ name: 'Drey', icon: '', purpose: '' });
  });

  it('sees by itself whether a folder is a Git repository, and Read only is a switch on the folder (req-703)', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    await firstWorkspace(workspaces);
    const code = gitDir('code', 'engine');
    const specs = dir('docs', 'specs');
    await workspaces.addSource('notes', code);
    await workspaces.addSource('notes', specs);
    const kinds = (): [string, string][] => workspaces.state().workspaces[0].sources.map((s) => [s.name, s.kind]);
    expect(kinds()).toEqual([['Notes', 'main'], ['engine', 'repository'], ['specs', 'folder']]);

    workspaces.setReadOnly('notes', 'specs', true);
    workspaces.setReadOnly('notes', 'engine', true);
    expect(kinds()).toEqual([['Notes', 'main'], ['engine', 'reference'], ['specs', 'reference']]);
    expect(fs.readFileSync(path.join(tmp, 'notes', '.drey', 'workspace.md'), 'utf8')).toMatch(/readonly: true/);
    workspaces.switchTo('notes');
    const specsVault = vaults.listVaults().find((v) => v.name === 'specs')!;
    await expect(vaults.writeFile('x.md', 'no', specsVault.id)).rejects.toThrow('is read only');

    workspaces.setReadOnly('notes', 'engine', false);
    expect(kinds()[1]).toEqual(['engine', 'repository']);
    expect(fs.readFileSync(path.join(tmp, 'notes', '.drey', 'workspace.md'), 'utf8')).not.toMatch(/references:|repositories:/);
  });

  it('a reference folder stays read only while another workspace is open, unless a workspace may write it', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    await firstWorkspace(workspaces);
    const archive = dir('archive');
    const shared = dir('shared');
    const make = (name: string, folders: string[], readOnlyFolders: string[]) =>
      workspaces.create({ name, color: '#93c47f', mainFolder: path.join(tmp, name), folders, readOnlyFolders });
    await make('Reader', [], [archive, shared]);
    await make('Writer', [shared], []);
    workspaces.switchTo('notes');
    const id = (name: string): string => vaults.listAllVaults().find((v) => path.basename(v.path) === name)!.id;

    await expect(vaults.writeFile('x.md', 'no', id('archive'))).rejects.toThrow('is read only');
    await expect(vaults.writeFile('x.md', 'yes', id('shared'))).resolves.toBeGreaterThan(0);
    expect(vaults.listOtherVaults().map((v) => [path.basename(v.path), v.kind]).sort()).toEqual([['Reader', 'folder'], ['Writer', 'folder'], ['archive', 'reference'], ['shared', 'folder']]);

    workspaces.switchTo('reader');
    await expect(vaults.writeFile('x.md', 'no', id('shared'))).rejects.toThrow('is read only');
  });

  it('keeps what a newer Drey wrote into the device file, at the top and in an entry', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    await firstWorkspace(workspaces);
    const stored = JSON.parse(fs.readFileSync(configFile(), 'utf8')) as { workspaces: object[] };
    fs.writeFileSync(configFile(), JSON.stringify({ ...stored, later: { a: 1 }, workspaces: [{ ...stored.workspaces[0], pinned: true }] }));

    const again = new WorkspaceManager(plainVaults(), configFile());
    again.start();
    await firstWorkspace(again, 'Second', path.join(tmp, 'second'));

    const saved = JSON.parse(fs.readFileSync(configFile(), 'utf8')) as { workspaces: object[] };
    expect(saved).toMatchObject({ version: 2, later: { a: 1 } });
    expect(saved.workspaces).toHaveLength(2);
    expect(saved.workspaces[0]).toMatchObject({ id: 'notes', pinned: true });
    expect(saved.workspaces[1]).not.toHaveProperty('pinned');
  });

  it('reads a definition of the older kinds: repositories are writable folders, references read only (req-703)', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    await firstWorkspace(workspaces);
    const code = gitDir('old', 'code');
    const archive = dir('old', 'archive');
    const file = path.join(tmp, 'notes', '.drey', 'workspace.md');
    fs.writeFileSync(file, `---
id: notes
name: Notes
repositories:
  code: ${JSON.stringify(code)}
references:
  archive: ${JSON.stringify(archive)}
---
`);
    const again = new WorkspaceManager(plainVaults(), configFile());
    again.start();
    expect(again.state().workspaces[0].sources.map((s) => [s.name, s.kind])).toEqual([['Notes', 'main'], ['code', 'repository'], ['archive', 'reference']]);
  });

  it('refuses Use existing folder… on a folder that does not exist', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    const result = await workspaces.create({ name: 'X', mainFolder: path.join(tmp, 'nowhere'), existingFolder: true, folders: [], readOnlyFolders: [] });
    expect(result).toEqual({ ok: false, error: 'This folder does not exist.' });
    expect(workspaces.inspectFolder(path.join(tmp, 'nowhere'))).toEqual({ exists: false, empty: true, repository: false });
  });

  it('moves the definition into a repository and back; the device keeps the paths', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    await firstWorkspace(workspaces);
    const repo = gitDir('code', 'drey');
    await workspaces.addSource('notes', repo);
    const state = workspaces.setDefinitionIn('notes', 'drey');
    expect(state.workspaces[0]).toMatchObject({ definitionIn: 'drey', definitionFile: path.join(repo, '.drey', 'workspace.md') });
    expect(fs.existsSync(path.join(repo, '.drey', 'workspace.md'))).toBe(true);
    expect(fs.existsSync(path.join(tmp, 'notes', '.drey', 'workspace.md'))).toBe(false);
    const next = new WorkspaceManager(new VaultManager(), configFile());
    next.start();
    expect(next.state().workspaces[0].sources.map((s) => s.name)).toEqual(['Notes', 'drey']);
    workspaces.removeSource('notes', 'drey');
    expect(fs.existsSync(path.join(tmp, 'notes', '.drey', 'workspace.md'))).toBe(true);
    expect(workspaces.state().workspaces[0]).toMatchObject({ definitionIn: 'main' });
  });

  it('shows a repository inside the main folder once, as its own root', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    await firstWorkspace(workspaces);
    const inner = dir('notes', 'clone');
    fs.writeFileSync(path.join(inner, 'readme.md'), '# r');
    fs.writeFileSync(path.join(tmp, 'notes', 'note.md'), '# n');
    await workspaces.addSource('notes', inner);
    const main = vaults.listVaults()[0];
    expect((await vaults.listFiles(main.id)).map((e) => e.name)).toEqual(['note.md']);
    expect(await vaults.listMarkdownFiles(main.id)).toEqual(['note.md']);
    expect(await vaults.listMarkdownFiles(vaults.listVaults()[1].id)).toEqual(['readme.md']);
  });

  it('does not read a version 1 registry (no migration)', () => {
    fs.writeFileSync(configFile(), JSON.stringify({ version: 1, workspaces: [{ mainFolder: dir('old'), id: 'old', name: 'Old' }], activeWorkspaceId: 'old' }));
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    workspaces.start();
    expect(workspaces.state().enabled).toBe(false);
  });

  it('reads the same workspaces again on the next start', async () => {
    const first = new WorkspaceManager(plainVaults(), configFile());
    await firstWorkspace(first);
    await firstWorkspace(first, 'Tickets', path.join(tmp, 'tickets'));
    first.switchTo('tickets');
    const vaults = new VaultManager();
    const second = new WorkspaceManager(vaults, configFile());
    second.start();
    expect(second.state().activeId).toBe('tickets');
    expect(vaults.getActiveVaultId()).toBe(second.state().workspaces.find((w) => w.id === 'tickets')?.sources[0]?.vaultId);
    expect(() => vaults.addVaultAt(dir('more'))).toThrow('Settings → Workspace');
  });

  it('writes the note folders into the definition and hands the active ones on (req-600)', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    const handed: unknown[] = [];
    workspaces.useNoteFolders((folders) => handed.push(folders));
    const id = await firstWorkspace(workspaces);
    expect(handed.at(-1)).toEqual({});

    workspaces.update(id, { templatesFolder: ' Vorlagen\\Notes/ ', dailyFolder: 'Journal' });
    const file = fs.readFileSync(path.join(tmp, 'notes', '.drey', 'workspace.md'), 'utf8');
    expect(file).toContain('templates: Vorlagen/Notes');
    expect(file).toContain('daily: Journal');
    expect(file).not.toContain('prompts:');
    expect(handed.at(-1)).toEqual({ templates: 'Vorlagen/Notes', daily: 'Journal' });

    workspaces.update(id, { templatesFolder: '' });
    expect(fs.readFileSync(path.join(tmp, 'notes', '.drey', 'workspace.md'), 'utf8')).not.toContain('templates:');
    expect(handed.at(-1)).toEqual({ daily: 'Journal' });
  });

  it('reports a note folder outside the main folder and keeps the device setting (req-600)', async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    const id = await firstWorkspace(workspaces);
    const state = workspaces.update(id, { promptsFolder: '../prompts' });
    const view = state.workspaces.find((w) => w.id === id);
    expect(view?.noteFolders.prompts).toBeUndefined();
    expect(view?.problems.join(' ')).toContain('prompts: ../prompts');
  });

  it("writes Pia's access into the definition, reads it again on the next start, and removes the key for the initial right (req-814)", async () => {
    const workspaces = new WorkspaceManager(plainVaults(), configFile());
    const id = await firstWorkspace(workspaces);
    const file = path.join(tmp, 'notes', '.drey', 'workspace.md');
    expect(workspaces.state().workspaces.find((w) => w.id === id)?.pia).toEqual(PIA_ACCESS_INITIAL);
    expect(fs.readFileSync(file, 'utf8')).not.toContain('pia:');

    const right = { default: 'open' as const, sources: { main: 'open' as const, drey: 'none' as const }, folders: { 'main/journal': 'ask' as const } };
    workspaces.update(id, { piaChange: { op: 'default', state: 'open' } });
    workspaces.update(id, { piaChange: { op: 'set', list: 'sources', key: 'main', state: 'open' } });
    workspaces.update(id, { piaChange: { op: 'set', list: 'sources', key: 'drey', state: 'none' } });
    const state = workspaces.update(id, { piaChange: { op: 'set', list: 'folders', key: 'main/journal', state: 'ask' } });
    expect(state.workspaces.find((w) => w.id === id)?.pia).toEqual(right);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).toContain('pia:');
    expect(text.indexOf('\npia:')).toBeGreaterThan(text.indexOf('\ncolor:'));
    // The right's own maps sit under `pia:`, never beside the workspace's keys.
    expect(text).not.toMatch(/^sources:/m);
    expect(text).not.toMatch(/^default:/m);
    expect(text).not.toMatch(/^folders:/m);
    expect(text).toMatch(/sources:\n\s+drey: none\n\s+main: open/);
    expect(text).toMatch(/folders:\n\s+'?main\/journal'?: ask/);

    // A patch that leaves the right out keeps it, and the next start reads it again.
    workspaces.update(id, { color: '#93c47f' });
    const second = new WorkspaceManager(new VaultManager(), configFile());
    second.start();
    expect(second.state().workspaces.find((w) => w.id === id)?.pia).toEqual(right);

    // The initial right removes the key, and a state that is none changes nothing.
    second.update(id, { piaChange: { op: 'remove', list: 'sources', key: 'main' } });
    second.update(id, { piaChange: { op: 'remove', list: 'sources', key: 'DREY' } });
    second.update(id, { piaChange: { op: 'remove', list: 'folders', key: 'main/journal' } });
    second.update(id, { piaChange: { op: 'default', state: 'ask' } });
    expect(fs.readFileSync(file, 'utf8')).not.toContain('pia:');
    second.update(id, { piaChange: { op: 'default', state: 'yes' as never } });
    expect(fs.readFileSync(file, 'utf8')).not.toContain('pia:');
    expect(second.state().workspaces.find((w) => w.id === id)?.pia).toEqual(PIA_ACCESS_INITIAL);
  });

  it('hands the deny list to Drey Service with the workspace (D-262), and none while the file adds none', async () => {
    const vaults = plainVaults();
    const workspaces = new WorkspaceManager(vaults, configFile());
    const id = await firstWorkspace(workspaces);
    expect(vaults.listWorkspaces().find((w) => w.id === id)).not.toHaveProperty('deny');
    workspaces.update(id, { deny: ['private-*.md', 'drafts/'] });
    expect(vaults.listWorkspaces().find((w) => w.id === id)?.deny).toEqual(['private-*.md', 'drafts/']);
  });
});
