import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MainPluginContext } from '../../../shared/plugin-api';
import plugin from './index';

/** Files git does not know, ignored ones too, stay as they are: git itself would replace an ignored one without a word. */

type Handler = (payload: unknown) => unknown;

let home: string;
let repo: string;
/** What the recycle bin takes; null: this volume has none. */
let bin: string[] | null;

const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (path: string, text: string): void => writeFileSync(join(repo, path), text);
const read = (path: string): string => readFileSync(join(repo, path), 'utf8');
const commit = (message: string): void => void (git('add', '.'), git('commit', '-q', '-m', message));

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
      keepVersion: () => Promise.resolve(true),
      // As the app's: without a bin the file goes for good, unless the caller asked for the bin only.
      delete: (path: string, opts?: { binOnly?: boolean }) => {
        if (bin === null && opts?.binOnly === true) {
          return Promise.resolve(false);
        }
        bin?.push(path);
        rmSync(join(repo, path), { recursive: true, force: true });
        return Promise.resolve(bin !== null);
      },
    },
    save: { onNoteSaved: () => () => undefined },
    abilities: { register: () => () => undefined },
    i18n: { t: (key: string, params: object = {}) => `${key} ${JSON.stringify(params)}` },
    log: () => undefined,
  } as unknown as MainPluginContext);
  return async (method, payload = {}) => handlers.get(method)!({ vaultId: 'v', ...payload });
}

/** `main` ignores `env.txt` and has one on disk; `other` tracks a file of that name. */
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'drey-git-ignored-')));
  repo = join(home, 'repo');
  mkdirSync(repo);
  bin = [];
  git('init', '-q', '-b', 'main');
  for (const [key, value] of [['core.autocrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false'], ['pull.rebase', 'false']]) {
    git('config', key!, value!);
  }
  write('.gitignore', 'env.txt\nbuild/\n');
  write('a.md', 'one\n');
  commit('one');
  git('switch', '-q', '-c', 'other');
  write('env.txt', 'theirs\n');
  git('add', '-f', 'env.txt');
  git('commit', '-q', '-m', 'two');
  git('switch', '-q', 'main');
  write('env.txt', 'mine\n');
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

/** `main` goes its own way, so that joining `other` is no fast-forward. */
const diverge = (): void => {
  write('b.md', 'b\n');
  commit('b');
};
/** `other` as the upstream of `main`, in a repository beside this one. */
const publish = (): void => {
  const origin = join(home, 'origin.git');
  git('init', '-q', '--bare', origin);
  git('remote', 'add', 'origin', origin);
  git('push', '-q', 'origin', 'other');
  git('branch', '-q', '--set-upstream-to=origin/other');
};

describe('an ignored file another branch tracks', () => {
  it('stops a switch, for a local and a remote branch', async () => {
    const call = await activate();
    await expect(call('checkout', { name: 'other' })).rejects.toThrow('git.main.switch_refused_untracked {"count":1,"path":"env.txt","name":"other"}');
    publish();
    git('branch', '-q', '-D', 'other');
    await expect(call('checkout', { name: 'origin/other', remote: true })).rejects.toThrow('git.main.switch_refused_untracked');
    expect(read('env.txt')).toBe('mine\n');
    expect(git('branch', '--show-current').trim()).toBe('main');
  });

  it('stops a switch that would put a file in place of an ignored folder', async () => {
    git('switch', '-q', '-c', 'file', 'main');
    write('build', 'a file\n');
    git('add', '-f', 'build');
    git('commit', '-q', '-m', 'build');
    git('switch', '-q', 'main');
    mkdirSync(join(repo, 'build'));
    write('build/out.txt', 'mine\n');
    const call = await activate();
    await expect(call('checkout', { name: 'file' })).rejects.toThrow('git.main.switch_refused_untracked {"count":1,"path":"build","name":"file"}');
    await expect(call('merge', { name: 'file' })).rejects.toThrow('git.main.in_the_way {"count":1,"files":"build/out.txt"}');
    expect(read('build/out.txt')).toBe('mine\n');
  });

  it.each([['fast-forward', false], ['merge commit', true]])('stops a merge (%s)', async (_, apart) => {
    if (apart) {
      diverge();
    }
    const before = git('rev-parse', 'HEAD');
    await expect((await activate())('merge', { name: 'other' })).rejects.toThrow('git.main.in_the_way {"count":1,"files":"env.txt"}');
    expect(read('env.txt')).toBe('mine\n');
    expect(git('rev-parse', 'HEAD')).toBe(before);
  });

  it.each([['fast-forward', false, 'false'], ['merge', true, 'false'], ['rebase', true, 'true']])('stops a pull (%s)', async (_, apart, rebase) => {
    publish();
    git('config', 'pull.rebase', rebase);
    if (apart) {
      diverge();
    }
    const before = git('rev-parse', 'HEAD');
    await expect((await activate())('pull')).rejects.toThrow('git.main.in_the_way {"count":1,"files":"env.txt"}');
    expect(read('env.txt')).toBe('mine\n');
    expect(git('rev-parse', 'HEAD')).toBe(before);
  });

  it.each([['fast-forward', false, 'false'], ['merge', true, 'false'], ['rebase', true, 'true']])('a pull that may run asks the remote once (%s)', async (_, apart, rebase) => {
    publish();
    git('config', 'pull.rebase', rebase);
    const asked = join(home, 'asked.txt').replace(/\\/g, '/');
    git('config', 'remote.origin.uploadpack', `echo asked >> '${asked}'; git-upload-pack`);
    rmSync(join(repo, 'env.txt'));
    if (apart) {
      diverge();
    }
    await (await activate())('pull');
    expect(read('env.txt')).toBe('theirs\n');
    expect(readFileSync(asked, 'utf8').trim().split('\n')).toEqual(['asked']);
    expect(git('log', '-1', '--format=%s').trim()).toBe(!apart ? 'two' : rebase === 'true' ? 'b' : "Merge remote-tracking branch 'origin/other'");
  });

  it('stops a stash that holds a file of the name', async () => {
    rmSync(join(repo, 'env.txt'));
    write('env.txt', 'stashed\n');
    git('add', '-f', 'env.txt');
    git('stash', 'push', '-q');
    write('env.txt', 'mine\n');
    const id = git('rev-parse', 'stash@{0}').trim();
    await expect((await activate())('stashPop', { id })).rejects.toThrow('git.main.in_the_way');
    expect(read('env.txt')).toBe('mine\n');
    expect(git('stash', 'list')).not.toBe('');
  });

  it('is no reason to refuse where the other side leaves it alone', async () => {
    // Both had it, `main` stopped tracking it, the other branch never touched it since.
    git('switch', '-q', 'other');
    git('switch', '-q', '-c', 'topic');
    write('c.md', 'c\n');
    commit('c');
    git('switch', '-q', 'other');
    git('rm', '-q', '--cached', 'env.txt');
    git('commit', '-q', '-m', 'untrack');
    write('env.txt', 'mine\n');
    await (await activate())('merge', { name: 'topic' });
    expect(read('env.txt')).toBe('mine\n');
    expect(read('c.md')).toBe('c\n');
  });
});

describe('discarding a file the repository does not know', () => {
  it('moves it to the recycle bin, and leaves it when there is none', async () => {
    write('new.txt', 'mine\n');
    const call = await activate();
    bin = null;
    await expect(call('discard', { paths: ['new.txt'] })).rejects.toThrow('git.main.no_version {"path":"new.txt"}');
    expect(read('new.txt')).toBe('mine\n');
    bin = [];
    await call('discard', { paths: ['new.txt'] });
    expect(bin).toEqual(['new.txt']);
    expect(existsSync(join(repo, 'new.txt'))).toBe(false);
  });

  it('never takes a repository that lies in this one', async () => {
    write('new.txt', 'mine\n');
    mkdirSync(join(repo, 'nested'));
    execFileSync('git', ['init', '-q'], { cwd: join(repo, 'nested') });
    write('nested/x.md', 'x\n');
    const call = await activate();
    await expect(call('discard', { paths: ['new.txt', 'nested/'] })).rejects.toThrow('git.main.nested_repository {"path":"nested/"}');
    expect(bin).toEqual([]);
    expect(read('nested/x.md')).toBe('x\n');
  });
});
