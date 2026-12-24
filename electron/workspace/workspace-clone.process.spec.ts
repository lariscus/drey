import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Stand-ins for the Electron APIs the managers touch; reset per test. */
const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn(() => Promise.resolve('')) },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from '../vault-manager';
import { WorkspaceGit, clonePercent, repositoryNameOf, sameRepositoryUrl } from './workspace-git';
import { WorkspaceManager } from './workspace-manager';

let tmp = '';

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'ignore' });
}

/** A bare repository (the "remote") with one commit holding `files`. */
function bareRepo(name: string, files: Record<string, string>): string {
  const work = path.join(tmp, 'seed', name);
  fs.mkdirSync(work, { recursive: true });
  git(work, 'init', '-q', '-b', 'main');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    fs.writeFileSync(path.join(work, file), text);
  }
  git(work, 'add', '.');
  git(work, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '-m', 'seed');
  const bare = path.join(tmp, 'remotes', `${name}.git`);
  git(tmp, 'clone', '-q', '--bare', work, bare);
  return bare;
}

/** Resolves once `test` holds after a workspace change (a clone's end). */
function until(workspaces: WorkspaceManager, test: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (test()) {
      resolve();
      return;
    }
    workspaces.onChange(() => {
      if (test()) {
        resolve();
      }
    });
  });
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-ws-clone-'));
  electronMock.userData = path.join(tmp, 'userData');
  fs.mkdirSync(electronMock.userData, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('git helpers', () => {
  it('reads one percentage from git progress lines', () => {
    expect(clonePercent('Receiving objects:  50% (5/10)')).toBe(45);
    expect(clonePercent('Resolving deltas: 100% (3/3), done.')).toBe(100);
    expect(clonePercent('Cloning into x...')).toBeNull();
  });

  it('names a repository after its URL', () => {
    expect(repositoryNameOf('https://dev.azure.com/org/p/_git/lariscus')).toBe('lariscus');
    expect(repositoryNameOf('git@github.com:org/drey.git')).toBe('drey');
    expect(sameRepositoryUrl('https://x/Drey.git/', 'https://x/drey')).toBe(true);
    for (const other of ['git@github.com:x/app.git', 'ssh://git@github.com:22/x/app', 'https://me@github.com/x/app/']) {
      expect(sameRepositoryUrl('https://github.com/x/app', other)).toBe(true);
    }
    for (const other of ['git@github.com:y/app.git', 'https://gitlab.com/x/app', 'C:/x/app']) {
      expect(sameRepositoryUrl('https://github.com/x/app', other)).toBe(false);
    }
    expect(sameRepositoryUrl('http://localhost:3000/x/app', 'http://localhost:4000/x/app')).toBe(false);
    expect(sameRepositoryUrl('C:\\repos\\app', 'c:/repos/app/')).toBe(true);
  });
});

describe('WorkspaceManager with a clone (req-508b)', () => {
  function manager(): WorkspaceManager {
    const workspaces = new WorkspaceManager(new VaultManager(), path.join(electronMock.userData, 'workspace-config.json'), new WorkspaceGit(() => Promise.resolve('git')));
    workspaces.setNewWorkspacesIn(path.join(tmp, 'Drey'));
    return workspaces;
  }

  it('checks a remote: ok for a repository, git’s own line for a missing one', async () => {
    const workspaces = manager();
    const remote = bareRepo('lariscus', { 'README.md': '# L' });
    expect(await workspaces.checkRemote(remote)).toEqual({ ok: true });
    const missing = await workspaces.checkRemote(path.join(tmp, 'remotes', 'nope.git'));
    expect(missing.ok).toBe(false);
  });

  it('creates the workspace at once and clones the URL into its main folder', async () => {
    const workspaces = manager();
    const remote = bareRepo('lariscus', { 'README.md': '# L' });
    const result = await workspaces.create({ name: 'Lariscus', url: remote, folders: [], readOnlyFolders: [] });
    expect(result).toEqual({ ok: true, id: 'lariscus' });
    const source = (): { exists: boolean; clone?: unknown } | undefined => workspaces.state().workspaces[0].sources.find((s) => s.name === 'lariscus');
    await until(workspaces, () => source()?.exists === true && source()?.clone === undefined);
    const main = path.join(tmp, 'Drey', 'Lariscus');
    expect(fs.existsSync(path.join(main, 'lariscus', 'README.md'))).toBe(true);
    const definition = fs.readFileSync(path.join(main, '.drey', 'workspace.md'), 'utf8');
    expect(definition).toContain('lariscus:');
    expect(definition).toContain('url:');
    expect(definition).not.toContain('path:');
  });

  it('takes a shared definition the cloned repository brings; the rest waits for Clone all', async () => {
    const docs = bareRepo('docs', { 'index.md': '# D' });
    const shared = [
      '---',
      'id: lariscus',
      'name: Lariscus web',
      'icon: "🐿️"',
      'repositories:',
      '  app:',
      `    url: ${path.join(tmp, 'remotes', 'app.git').replace(/\\/g, '/')}`,
      '  docs:',
      `    url: ${docs.replace(/\\/g, '/')}`,
      '---',
      'Planning and tickets.',
      '',
    ].join('\n');
    const app = bareRepo('app', { '.drey/workspace.md': shared });
    const workspaces = manager();
    await workspaces.create({ name: 'App', url: app.replace(/\\/g, '/'), folders: [], readOnlyFolders: [] });
    await until(workspaces, () => workspaces.state().workspaces[0]?.definitionIn === 'app');
    const view = workspaces.state().workspaces[0];
    expect(view).toMatchObject({ id: 'lariscus', name: 'Lariscus web', icon: '🐿️', purpose: 'Planning and tickets.', active: true });
    expect(view.sources.find((s) => s.name === 'docs')).toMatchObject({ exists: false });
    expect(fs.existsSync(path.join(view.mainFolder, '.drey', 'workspace.md'))).toBe(false);
    workspaces.cloneMissing('lariscus');
    await until(workspaces, () => workspaces.state().workspaces[0].sources.find((s) => s.name === 'docs')?.exists === true);
    expect(fs.existsSync(path.join(view.mainFolder, 'docs', 'index.md'))).toBe(true);
  });

  it('keeps what was marked while the clone ran, beside the marks of the shared definition; the stricter one wins', async () => {
    const url = path.join(tmp, 'remotes', 'app.git').replace(/\\/g, '/');
    const shared = ['---', 'id: shared', 'name: Shared', 'folders:', '  code:', `    url: ${url}`, 'deny:', '  - "*.sql"', 'pia:', '  folders:', '    main/Both: private', '    code/lib: open', '---', ''].join('\n');
    bareRepo('app', { '.drey/workspace.md': shared });
    const workspaces = manager();
    await workspaces.create({ name: 'App', url, folders: [], readOnlyFolders: [] });
    const id = workspaces.state().workspaces[0].id;
    const set = (list: 'sources' | 'folders', key: string, state: 'local' | 'none'): void => void workspaces.update(id, { piaChange: { op: 'set', list, key, state } });
    set('folders', 'main/Clients', 'local');
    set('folders', 'main/Both', 'none');
    set('folders', 'app/lib', 'local');
    workspaces.update(id, { deny: ['*.key'] });
    await until(workspaces, () => workspaces.state().workspaces[0]?.definitionIn === 'code');

    const view = workspaces.state().workspaces[0];
    expect(view.pia?.folders).toEqual({ 'main/Clients': 'local', 'main/Both': 'none', 'code/lib': 'local' });
    expect([...view.deny!].sort()).toEqual(['*.key', '*.sql']);
    expect(view.problems).toEqual([]);
  });

  it('does not take a shared definition whose lists cannot be read while there are marks to put into them', async () => {
    const url = path.join(tmp, 'remotes', 'app.git').replace(/\\/g, '/');
    bareRepo('app', { '.drey/workspace.md': ['---', 'id: shared', 'name: Shared', 'folders:', '  code:', `    url: ${url}`, 'pia:', '  folders:', '    code/lib: privat', '---', ''].join('\n') });
    const workspaces = manager();
    await workspaces.create({ name: 'App', url, folders: [], readOnlyFolders: [] });
    const id = workspaces.state().workspaces[0].id;
    workspaces.update(id, { piaChange: { op: 'set', list: 'folders', key: 'main/Clients', state: 'local' } });
    const source = (): { exists: boolean; clone?: unknown } | undefined => workspaces.state().workspaces[0].sources.find((s) => s.kind !== 'main');
    await until(workspaces, () => source()?.exists === true && source()?.clone === undefined);
    const view = workspaces.state().workspaces[0];
    expect(view.definitionIn).toBe('main');
    expect(view.pia?.folders).toEqual({ 'main/Clients': 'local' });
    expect(fs.readFileSync(path.join(view.mainFolder, 'app', '.drey', 'workspace.md'), 'utf8')).toContain('code/lib: privat');
  });

  it('keeps a failed clone on its source until it is retried', async () => {
    const workspaces = manager();
    await workspaces.create({ name: 'Broken', url: path.join(tmp, 'remotes', 'gone.git'), folders: [], readOnlyFolders: [] });
    const source = (): { clone?: { state: string } } | undefined => workspaces.state().workspaces[0].sources.find((s) => s.name === 'gone');
    await until(workspaces, () => source()?.clone?.state === 'failed');
    expect(source()?.clone).toMatchObject({ state: 'failed' });
  });
});
