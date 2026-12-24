import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));
const locked = vi.hoisted(() => ({ file: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn() },
  BrowserWindow: { getAllWindows: () => [] },
}));

/** A file another program holds: writing it fails. */
vi.mock('../safe-file', async (original) => {
  const real = await original<typeof import('../safe-file')>();
  const atomicWriteFileSync: typeof real.atomicWriteFileSync = (file, ...rest) => {
    if (file === locked.file) {
      throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    }
    real.atomicWriteFileSync(file, ...rest);
  };
  return { ...real, atomicWriteFileSync };
});

import { dialog } from 'electron';
import { sentScenes, type SentScenes, type SentWorkspace } from '../../test-support/away-workspaces';
import { decideAccess, vaultAccessOf } from '../../shared/vault-tools';
import { VaultManager } from '../vault-manager';
import { WorkspaceManager } from './workspace-manager';

/** A workspace whose file is out of reach stays closed with every folder it had, also where another workspace holds one. */
let tmp = '';
let vaults: VaultManager;
let manager: WorkspaceManager;

const at = (...parts: string[]): string => path.join(tmp, ...parts);
const dir = (...parts: string[]): string => (fs.mkdirSync(at(...parts), { recursive: true }), at(...parts));
const configFile = (): string => at('userData', 'workspace-config.json');
const definition = (name: string): string => at(name, '.drey', 'workspace.md');

function start(): void {
  vaults = new VaultManager();
  manager = new WorkspaceManager(vaults, configFile());
  manager.start();
}

async function workspace(name: string, folders: string[]): Promise<string> {
  const made = await manager.create({ name, mainFolder: dir(name), existingFolder: true, folders, readOnlyFolders: [] });
  if (!made.ok) {
    throw new Error(made.error);
  }
  return made.id;
}

/** What Drey sends for the folders, and what the models of the desk may read of `app`, a folder both workspaces hold. */
function readers(folder = at('app')): { sent: SentWorkspace[]; access: Record<string, unknown> } {
  manager.state();
  const all = JSON.parse(JSON.stringify(vaults.listWorkspaces())) as ReturnType<VaultManager['listWorkspaces']>;
  const id = vaults.listAllVaults().find((v) => path.resolve(v.path) === folder)!.id;
  const sent = all.map(({ color: _color, icon: _icon, purpose: _purpose, ticketStore: _store, sources, ...rest }) => ({ ...rest, sources: sources.map(({ vaultName: _name, ...source }) => source) }));
  return {
    sent,
    access: { untrusted: decideAccess(vaultAccessOf(all, false), id, 'a.md'), trusted: decideAccess(vaultAccessOf(all, true), id, 'a.md') },
  };
}
const SHUT = { untrusted: 'none', trusted: 'none' };

/** The scenes the crew's readers are run over, with this run's folders and vault ids. */
const scenes = (): SentScenes => sentScenes(tmp, (folder) => vaults.listAllVaults().find((v) => v.path === folder)!.id);

let one = '';
let two = '';
beforeEach(async () => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-away-')));
  electronMock.userData = dir('userData');
  start();
  one = await workspace('one', [dir('app')]);
  two = await workspace('two', [at('app')]);
  manager.update(one, { piaChange: { op: 'set', list: 'sources', key: 'app', state: 'none' }, deny: ['*.sql'] });
  manager.switchTo(two);
});
afterEach(() => {
  locked.file = '';
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const drive = { away: () => fs.renameSync(at('one'), at('one-away')), back: () => fs.renameSync(at('one-away'), at('one')) };

describe('a workspace whose file is out of reach', () => {
  it.each([
    ['its drive is away', false, false, () => drive.away()],
    ['its drive is away at the start', true, false, () => drive.away()],
    ['its file is gone at the start', true, true, () => fs.rmSync(definition('one'))],
    ['its file has no readable header at the start', true, true, () => fs.writeFileSync(definition('one'), 'nothing')],
  ])('keeps its folders closed for every reader when %s', (_what, restart, there, happens) => {
    happens();
    if (restart) {
      start();
    }
    const { sent, access } = readers();
    expect(access).toEqual(SHUT);
    expect(sent).toEqual(scenes().away(there));
  });

  it('counts by its file again once that can be read, and not by what was remembered', () => {
    drive.away();
    start();
    manager.state();
    drive.back();
    fs.writeFileSync(definition('one'), fs.readFileSync(definition('one'), 'utf8').replace(/pia:[\s\S]*?(?=\n\w|\n---)/, 'language: de').replace(/\ndeny:[\s\S]*?(?=\n\w|\n---)/, ''));
    const again = readers();
    expect(again.access).toMatchObject({ untrusted: 'open' });
    expect(again.sent).toEqual(scenes().readAgain());
    drive.away();
    start();
    const { sent, access } = readers();
    expect(access).toEqual(SHUT);
    expect(sent).toEqual(scenes().awayUnmarked());
  });

  it('remembers a folder renamed or located in Drey by its new place, and nothing of a removed workspace', async () => {
    const id = vaults.listAllVaults().find((v) => v.path === at('one'))!.id;
    dir('one', 'inner');
    await manager.addSource(one, at('one', 'inner'));
    await vaults.renameEntry('inner', 'moved', id);
    fs.cpSync(at('app'), at('app2'), { recursive: true });
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [at('app2')] });
    await manager.locate(one, vaults.listAllVaults().find((v) => v.path === at('app'))!.id);
    await manager.addSource(two, at('app2'));
    drive.away();
    start();
    expect(manager.state().workspaces.find((ws) => ws.id === one)!.sources.map((source) => source.path)).toEqual([at('one'), at('app2'), at('one', 'moved')]);
    const located = readers(at('app2'));
    expect(located.access).toEqual(SHUT);
    expect(located.sent).toEqual(scenes().located());

    manager.forget(one);
    expect(fs.readFileSync(configFile(), 'utf8')).not.toContain('*.sql');
    start();
    expect(readers(at('app2')).access).toMatchObject({ untrusted: 'open' });
  });

  it('remembers where a link of it led', async () => {
    fs.symlinkSync(dir('real'), at('one', 'link'), 'junction');
    await manager.addSource(one, at('one', 'link'));
    await manager.addSource(two, at('real'));
    drive.away();
    start();
    const { sent, access } = readers(at('real'));
    expect(access).toEqual(SHUT);
    expect(sent).toEqual(scenes().linked());
  });

  it('closes what is known, and says so, when this device remembers nothing yet', async () => {
    const config = JSON.parse(fs.readFileSync(configFile(), 'utf8')) as { workspaces: Record<string, unknown>[] };
    fs.writeFileSync(configFile(), JSON.stringify({ ...config, workspaces: config.workspaces.map(({ lastRead: _forgotten, ...entry }) => entry) }));
    drive.away();
    start();
    const { sent, access } = readers();
    expect(access).toMatchObject({ untrusted: 'open' });
    expect(sent).toEqual(scenes().unremembered());
    expect(manager.state().workspaces[0]!.problems.join(' ')).toContain('"one"');
  });

  it('remembers what closes the folders and nothing else of the file', () => {
    const file = definition('one');
    const text = fs.readFileSync(file, 'utf8').replace(/folders:\n( +)app:.*/, 'folders:\n$1app:\n$1$1url: https://me:t0ken@git.example/app.git');
    expect(text).toContain('t0ken');
    fs.writeFileSync(file, `${text}\nWhat this work is about.\n`);
    const config = JSON.parse(fs.readFileSync(configFile(), 'utf8')) as { workspaces: Record<string, unknown>[] };
    config.workspaces[0]!['lastRead'] = { ...(config.workspaces[0]!['lastRead'] as object), text };
    fs.writeFileSync(configFile(), JSON.stringify(config));
    start();
    expect(fs.readFileSync(configFile(), 'utf8')).not.toMatch(/t0ken|git\.example|What this work/);
    expect(fs.readFileSync(configFile(), 'utf8')).toContain('*.sql');
  });

  it('says what to do when a shared folder is renamed meanwhile', async () => {
    dir('app', 'sub');
    const app = vaults.listAllVaults().find((v) => v.path === at('app'))!.id;
    drive.away();
    await expect(vaults.renameEntry('sub', 'sub2', app)).rejects.toThrow(/Connect the drive .* or remove the workspace/);
    expect(fs.existsSync(at('app', 'sub'))).toBe(true);
  });

  it('is not written back from what was remembered', () => {
    fs.rmSync(definition('one'));
    start();
    expect(() => manager.update(one, { purpose: 'new' })).toThrow();
    expect(fs.existsSync(definition('one'))).toBe(false);
  });
});

describe('a device config that cannot be written', () => {
  const mark = (): void => {
    const file = definition('two');
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\n---/, '\npia:\n  sources:\n    app: none\n---'));
  };
  const warned = (): ReturnType<typeof vi.spyOn> => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  it('does not hold back a mark the file got outside Drey, and is written with the next change that is read', async () => {
    const said = warned();
    manager.update(one, { piaChange: { op: 'set', list: 'sources', key: 'app', state: 'open' } });
    expect(readers().access).toMatchObject({ untrusted: 'open' });
    locked.file = configFile();
    mark();
    expect(readers().access).toMatchObject({ untrusted: 'none', trusted: 'none' });
    expect(readers().access).toMatchObject({ untrusted: 'none' });
    expect(said).toHaveBeenCalled();
    locked.file = '';
    fs.appendFileSync(definition('one'), '\n');
    manager.state();
    const kept = JSON.parse(fs.readFileSync(configFile(), 'utf8')) as { workspaces: { lastRead: { text: string } }[] };
    expect(kept.workspaces[1]!.lastRead.text).toContain('none');
  });

  it('does not stop Drey at the start', async () => {
    warned();
    mark();
    locked.file = configFile();
    expect(() => start()).not.toThrow();
    expect(readers().access).toMatchObject({ untrusted: 'none' });
  });

  it('leaves a renamed source marked where it is now', async () => {
    warned();
    const id = vaults.listAllVaults().find((v) => v.path === at('one'))!.id;
    dir('one', 'inner');
    await manager.addSource(one, at('one', 'inner'));
    manager.update(one, { piaChange: { op: 'set', list: 'sources', key: 'inner', state: 'none' } });
    locked.file = configFile();
    await vaults.renameEntry('inner', 'moved', id);
    expect(decideAccess(vaultAccessOf(vaults.listWorkspaces(), true), id, 'moved/a.md')).toBe('none');
    expect(manager.state().workspaces[0]!.sources.map((source) => source.path)).toContain(at('one', 'moved'));
  });

  it('refuses a change of its own whole: nothing else was changed for it', () => {
    dir('app', '.git');
    manager.switchTo(one);
    locked.file = configFile();
    expect(() => manager.forget(one)).toThrow('EPERM');
    expect(manager.state().workspaces.map((ws) => ws.id)).toEqual([one, two]);
    expect(() => manager.setDefinitionIn(one, 'app')).toThrow('EPERM');
    expect(fs.existsSync(definition('one'))).toBe(true);
  });
});

it('a change of a workspace whose folder is gone is refused, and the folder is not made anew', () => {
  fs.renameSync(at('one'), at('one-away'));
  expect(() => manager.update(one, { purpose: 'new' })).toThrow('is not there');
  expect(fs.existsSync(at('one'))).toBe(false);
});

it.each([
  ['moving its file back', () => manager.setDefinitionIn(one, 'main')],
  ['removing the repository with its file', () => manager.removeSource(one, 'app')],
])('%s is refused whole while the main folder is gone', (_what, change) => {
  dir('app', '.git');
  fs.writeFileSync(at('app', '.git', 'HEAD'), 'ref: refs/heads/main\n');
  manager.switchTo(one);
  manager.setDefinitionIn(one, 'app');
  const before = [fs.readFileSync(definition('app'), 'utf8'), fs.readFileSync(configFile(), 'utf8')];
  fs.renameSync(at('one'), at('one-away'));
  expect(change).toThrow('is not there');
  expect(fs.existsSync(at('one'))).toBe(false);
  expect([fs.readFileSync(definition('app'), 'utf8'), fs.readFileSync(configFile(), 'utf8')]).toEqual(before);
});
