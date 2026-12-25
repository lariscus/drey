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
import { localGitState } from './local-git-state';
import { FIRST_COMMIT_MESSAGE, WorkspaceGit } from './workspace-git';
import { WorkspaceManager } from './workspace-manager';

let tmp = '';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
}

function manager(): WorkspaceManager {
  fs.writeFileSync(path.join(electronMock.userData, 'vault-config.json'), JSON.stringify({ version: 2, vaults: [], activeVaultId: null }));
  return new WorkspaceManager(new VaultManager(), path.join(electronMock.userData, 'workspace-config.json'), new WorkspaceGit(() => Promise.resolve('git')));
}

function bare(name: string): string {
  const at = path.join(tmp, 'remotes', `${name}.git`);
  fs.mkdirSync(at, { recursive: true });
  git(at, 'init', '-q', '--bare');
  return at;
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-ws-new-repos-'));
  electronMock.userData = path.join(tmp, 'userData');
  fs.mkdirSync(electronMock.userData, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('New workspace…: code repositories (req-644b)', () => {
  it('makes a new empty repository on main with one first commit; the notes folder is no repository', async () => {
    const workspaces = manager();
    const main = path.join(tmp, 'Nutty Express');
    const result = await workspaces.create({ name: 'Nutty Express', mainFolder: main, newRepositories: ['assets'], folders: [], readOnlyFolders: [] });
    expect(result).toMatchObject({ ok: true });
    const repo = path.join(main, 'assets');
    expect(git(repo, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('main');
    expect(git(repo, 'log', '--format=%s', 'main').split('\n')).toEqual([FIRST_COMMIT_MESSAGE]);
    expect(fs.existsSync(path.join(main, '.git'))).toBe(false);
    const view = workspaces.state().workspaces[0];
    const source = view.sources.find((s) => s.name === 'assets');
    expect(source).toMatchObject({ kind: 'repository', exists: true, localGit: { branch: 'main' } });
    expect(fs.readFileSync(view.definitionFile, 'utf8')).toContain('assets');
  });

  it('refuses a new repository whose folder is not empty, and makes nothing', async () => {
    const workspaces = manager();
    const main = path.join(tmp, 'Existing');
    fs.mkdirSync(path.join(main, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(main, 'assets', 'x.txt'), 'x');
    const result = await workspaces.create({ name: 'Existing', mainFolder: main, existingFolder: true, newRepositories: ['assets'], folders: [], readOnlyFolders: [] });
    expect(result).toMatchObject({ ok: false });
    expect(fs.existsSync(path.join(main, 'assets', '.git'))).toBe(false);
  });

  it('clones a row into the folder the dialog names', async () => {
    const workspaces = manager();
    const remote = bare('nutty-express');
    const main = path.join(tmp, 'Game');
    // The clone runs on after the answer; it ends with this word, and only then may its folder go.
    const cloned = new Promise<void>((resolve) => workspaces.onChange((appeared) => { if (appeared) resolve(); }));
    const result = await workspaces.create({ name: 'Game', mainFolder: main, clones: [{ url: remote, folder: 'game-code' }], folders: [], readOnlyFolders: [] });
    expect(result).toMatchObject({ ok: true });
    const source = workspaces.state().workspaces[0].sources.find((s) => s.kind === 'repository');
    expect(source).toMatchObject({ name: 'game-code', url: remote, path: path.join(main, 'game-code') });
    await cloned;
    expect(fs.existsSync(path.join(main, 'game-code', '.git'))).toBe(true);
  });

  it('Add remote… checks the URL, adds origin, writes the URL; a bad URL changes nothing', async () => {
    const workspaces = manager();
    const main = path.join(tmp, 'Remote');
    const made = await workspaces.create({ name: 'Remote', mainFolder: main, newRepositories: ['app'], folders: [], readOnlyFolders: [] });
    const id = made.ok ? made.id : '';
    const repo = path.join(main, 'app');

    const refused = await workspaces.addRemote(id, 'app', path.join(tmp, 'remotes', 'missing.git'));
    expect(refused.ok).toBe(false);
    expect(git(repo, 'remote')).toBe('');

    const remote = bare('app');
    const added = await workspaces.addRemote(id, 'app', remote);
    expect(added.ok).toBe(true);
    expect(git(repo, 'remote', 'get-url', 'origin')).toBe(remote);
    const source = workspaces.state().workspaces[0].sources.find((s) => s.name === 'app');
    expect(source).toMatchObject({ url: remote });
    expect(source?.localGit).toBeUndefined();
  });
});

describe('localGitState (req-644b)', () => {
  it('names the branch of a repository with no remote, and nothing once it has one', () => {
    const repo = path.join(tmp, 'r');
    fs.mkdirSync(repo);
    expect(localGitState(repo)).toBeNull();
    git(repo, 'init', '-q', '-b', 'trunk');
    expect(localGitState(repo)).toEqual({ branch: 'trunk' });
    git(repo, 'remote', 'add', 'origin', 'https://example.test/r.git');
    expect(localGitState(repo)).toBeNull();
  });
});
