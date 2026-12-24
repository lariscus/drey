import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const electronMock = vi.hoisted(() => ({ userData: '' }));

vi.mock('electron', () => ({
  app: { getPath: () => electronMock.userData },
  dialog: { showOpenDialog: vi.fn() },
  shell: { trashItem: vi.fn(), showItemInFolder: vi.fn(), openPath: vi.fn(() => Promise.resolve('')) },
  BrowserWindow: { getAllWindows: () => [] },
}));

import { VaultManager } from '../vault-manager';
import { gitHead } from './local-git-state';
import { WorkspaceGit } from './workspace-git';
import { WorkspaceManager } from './workspace-manager';

let tmp = '';

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'init.defaultBranch=master', ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
}

function manager(): WorkspaceManager {
  const workspaces = new WorkspaceManager(new VaultManager(), path.join(electronMock.userData, 'workspace-config.json'), new WorkspaceGit(() => Promise.resolve('git')));
  workspaces.setNewWorkspacesIn(path.join(tmp, 'Drey'));
  return workspaces;
}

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

/** A repository with commits on `main` and `develop`, pushed to a bare remote that also has `release`. */
function repoWithBranches(): { repo: string; remote: string } {
  const remote = path.join(tmp, 'remotes', 'engine.git');
  const repo = path.join(tmp, 'code', 'engine-tools');
  fs.mkdirSync(remote, { recursive: true });
  fs.mkdirSync(repo, { recursive: true });
  git(remote, 'init', '-q', '--bare', '-b', 'main');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'commit', '-q', '--allow-empty', '-m', 'one');
  git(repo, 'branch', 'develop');
  git(repo, 'branch', 'release');
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', '-q', 'origin', 'main', 'release');
  git(repo, 'branch', '-D', 'release');
  git(repo, 'fetch', '-q', 'origin');
  return { repo, remote };
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'drey-ws-branch-')));
  electronMock.userData = path.join(tmp, 'userData');
  fs.mkdirSync(electronMock.userData, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('the branch per repository and the empty clone (req-645, real git)', () => {
  it('an empty clone gets its branch from HEAD, shows no commit yet, and Make first commit makes one', async () => {
    const remote = path.join(tmp, 'remotes', 'nutty-express.git');
    fs.mkdirSync(remote, { recursive: true });
    git(remote, 'init', '-q', '--bare');
    const workspaces = manager();
    await workspaces.create({ name: 'Nutty Express', clones: [{ url: remote, folder: 'nutty-express' }], folders: [], readOnlyFolders: [] });
    const source = (): { exists: boolean; clone?: unknown; branch?: string; unborn?: true; path: string } | undefined =>
      workspaces.state().workspaces[0].sources.find((s) => s.name === 'nutty-express');
    await until(workspaces, () => source()?.exists === true && source()?.clone === undefined && source()?.branch !== undefined);
    const head = gitHead(source()!.path)!;
    expect(head.unborn).toBe(true);
    expect(source()).toMatchObject({ branch: head.branch, unborn: true });
    const definition = fs.readFileSync(path.join(tmp, 'Drey', 'Nutty Express', '.drey', 'workspace.md'), 'utf8');
    expect(definition).toContain(`branch: ${head.branch}`);

    const made = await workspaces.firstCommit('nutty-express', 'nutty-express');
    expect(made.ok).toBe(true);
    expect(git(source()!.path, 'log', '--format=%s')).toBe('Initial commit');
    expect(source()?.unborn).toBeUndefined();
    expect(source()?.branch).toBe(head.branch);
  });

  it('a linked repository joins on its current branch or the one the dialog picked; a new one on main', async () => {
    const { repo } = repoWithBranches();
    git(repo, 'checkout', '-q', 'develop');
    const workspaces = manager();
    await workspaces.create({ name: 'Variants', newRepositories: ['assets'], folders: [repo], readOnlyFolders: [] });
    const sources = workspaces.state().workspaces[0].sources;
    expect(sources.find((s) => s.name === 'engine-tools')?.branch).toBe('develop');
    expect(sources.find((s) => s.name === 'assets')?.branch).toBe('main');

    const other = manager();
    await other.create({ name: 'Release', mainFolder: path.join(tmp, 'Drey', 'Release'), folders: [repo], folderBranches: { [repo]: 'main' }, readOnlyFolders: [] });
    const release = other.state().workspaces.find((w) => w.id === 'release')!;
    expect(release.sources.find((s) => s.name === 'engine-tools')?.branch).toBe('main');
  });

  it('lists local and remote branches, and a remote-only branch chosen in Settings gets its local tracking branch', async () => {
    const { repo, remote } = repoWithBranches();
    const workspaces = manager();
    await workspaces.create({ name: 'Engine', folders: [repo], readOnlyFolders: [] });
    expect(await workspaces.branches(repo)).toEqual(['main', 'develop', 'release']);
    expect([...(await workspaces.branches(remote))].sort()).toEqual(['main', 'release']);

    const set = await workspaces.setBranch('engine', 'engine-tools', 'release');
    expect(set.ok).toBe(true);
    expect(git(repo, 'rev-parse', '--abbrev-ref', 'release@{upstream}')).toBe('origin/release');
    expect(workspaces.state().workspaces[0].sources.find((s) => s.name === 'engine-tools')?.branch).toBe('release');
    expect(fs.readFileSync(path.join(tmp, 'Drey', 'Engine', '.drey', 'workspace.md'), 'utf8')).toContain('branch: release');
  });
});
