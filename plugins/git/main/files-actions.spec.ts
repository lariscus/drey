import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MainPluginContext } from '../../../shared/plugin-api';
import type { GitBranch } from '../shared/status';
import plugin from './index';

/** What the Files panel asks of main, over real git: a refused switch, a discard that keeps the file, a branch's folder. */

type Handler = (payload: unknown) => unknown;

let home: string;
let repo: string;
/** The files asked to be kept, with the text each had then. */
let kept: Array<[string, string]>;
let keeps: boolean;

const git = (...args: string[]): string => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (path: string, text: string): void => writeFileSync(join(repo, path), text);
const read = (path: string): string => readFileSync(join(repo, path), 'utf8');

async function activate(): Promise<(method: string, payload?: object) => Promise<unknown>> {
  const handlers = new Map<string, Handler>();
  await plugin.activate({
    config: { get: () => Promise.resolve(undefined) },
    app: { onWillQuit: () => () => undefined },
    ipc: { handle: (method: string, handler: Handler) => handlers.set(method, handler), emit: () => undefined },
    vault: {
      listVaults: () => Promise.resolve([{ id: 'v', name: 'v', path: repo, exists: true, active: true }]),
      onChanged: () => () => undefined,
      managedBy: () => null,
      announceChanges: () => undefined,
      unsavedTabs: () => Promise.resolve([]),
      keepVersion: (path: string) => (kept.push([path, read(path)]), Promise.resolve(keeps)),
    },
    save: { onNoteSaved: () => () => undefined },
    abilities: { register: () => () => undefined },
    i18n: { t: (key: string, params: object = {}) => `${key} ${JSON.stringify(params)}` },
    log: () => undefined,
  } as unknown as MainPluginContext);
  return async (method, payload = {}) => handlers.get(method)!({ vaultId: 'v', ...payload });
}

beforeEach(() => {
  home = realpathSync.native(mkdtempSync(join(tmpdir(), 'drey-git-files-')));
  repo = join(home, 'repo');
  mkdirSync(repo);
  kept = [];
  keeps = true;
  git('init', '-q', '-b', 'main');
  for (const [key, value] of [['core.autocrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.com']]) {
    git('config', key, value);
  }
  write('a.md', 'one\n');
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  git('switch', '-q', '-c', 'other');
  write('a.md', 'two\n');
  write('new.md', 'theirs\n');
  git('add', '.');
  git('commit', '-q', '-m', 'two');
  git('switch', '-q', 'main');
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('a switch git refuses', () => {
  it('names the uncommitted file in the way, and changes nothing', async () => {
    write('a.md', 'mine\n');
    const call = await activate();
    await expect(call('checkout', { name: 'other' })).rejects.toThrow('git.main.switch_refused {"count":1,"path":"a.md","name":"other"}');
    expect(git('branch', '--show-current').trim()).toBe('main');
    expect(read('a.md')).toBe('mine\n');
    expect(existsSync(join(repo, 'new.md'))).toBe(false);
  });

  it('says it of a file the repository does not know, too', async () => {
    write('new.md', 'mine\n');
    const call = await activate();
    await expect(call('checkout', { name: 'other' })).rejects.toThrow('git.main.switch_refused_untracked {"count":1,"path":"new.md","name":"other"}');
    expect(read('new.md')).toBe('mine\n');
  });
});

describe('discarding', () => {
  it('keeps the file as it was before git replaces it', async () => {
    write('a.md', 'mine\n');
    await (await activate())('discard', { paths: ['a.md'] });
    expect(kept).toEqual([['a.md', 'mine\n']]);
    expect(read('a.md')).toBe('one\n');
  });

  it('changes nothing when the file could not be kept', async () => {
    write('a.md', 'mine\n');
    keeps = false;
    await expect((await activate())('discard', { paths: ['a.md'] })).rejects.toThrow('git.main.no_version');
    expect(read('a.md')).toBe('mine\n');
  });
});

describe('the folder of a branch', () => {
  it('is where a worktree has it checked out', async () => {
    const folder = join(home, 'seed');
    git('worktree', 'add', '-q', '-b', 't/seed', folder);
    const branches = (await (await activate())('branches')) as GitBranch[];
    const at = (name: string): string | undefined => branches.find((branch) => branch.name === name)?.folder;
    expect(resolve(at('t/seed')!)).toBe(resolve(folder));
    expect(resolve(at('main')!)).toBe(resolve(repo));
    expect(at('other')).toBeUndefined();
  });

  it('is not opened when the branch has none, or its folder is gone', async () => {
    const call = await activate();
    await expect(call('openBranchFolder', { name: 'other' })).rejects.toThrow('git.main.no_branch_folder');
    const folder = join(home, 'seed');
    git('worktree', 'add', '-q', '-b', 't/seed', folder);
    rmSync(folder, { recursive: true, force: true });
    await expect(call('openBranchFolder', { name: 't/seed' })).rejects.toThrow('git.main.no_branch_folder');
  });
});
