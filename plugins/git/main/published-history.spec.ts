import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MainPluginContext } from '../../../shared/plugin-api';
import plugin from './index';

/** History that others may have is never rewritten: an amend of a published commit is refused, and no push is forced. */
type Handler = (payload: unknown) => unknown;

let home: string;
let repo: string;
let origin: string;
let handlers: Map<string, Handler>;

const gitIn = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const git = (...args: string[]): string => gitIn(repo, ...args);
const call = async (method: string, payload: object = {}): Promise<unknown> => handlers.get(method)!({ vaultId: 'v', ...payload });
const commit = (text: string): void => {
  writeFileSync(join(repo, 'a.md'), text);
  git('add', '.');
  git('commit', '-q', '-m', text);
};

beforeEach(async () => {
  home = realpathSync.native(mkdtempSync(join(tmpdir(), 'drey-git-published-')));
  repo = join(home, 'repo');
  origin = join(home, 'origin.git');
  mkdirSync(repo);
  gitIn(home, 'init', '-q', '--bare', '-b', 'main', origin);
  git('init', '-q', '-b', 'main');
  for (const [key, value] of [['core.autocrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.com']]) {
    git('config', key!, value!);
  }
  git('remote', 'add', 'origin', origin);
  commit('one');
  handlers = new Map();
  await plugin.activate({
    config: { get: () => Promise.resolve(undefined) },
    app: { onWillQuit: () => () => undefined },
    ipc: { handle: (method: string, handler: Handler) => handlers.set(method, handler), emit: () => undefined },
    vault: {
      listVaults: () => Promise.resolve([{ id: 'v', name: 'v', path: repo, exists: true, active: true }]),
      onChanged: () => () => undefined,
      managedBy: () => null,
      announceChanges: () => undefined,
      announceFileChanges: () => undefined,
      unsavedTabs: () => Promise.resolve([]),
    },
    save: { onNoteSaved: () => () => undefined },
    abilities: { register: () => () => undefined },
    i18n: { t: (key: string) => key },
    log: () => undefined,
  } as unknown as MainPluginContext);
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe('amending', () => {
  const amend = (): Promise<unknown> => call('commit', { message: 'again', amend: true });

  it('is refused for a commit that lies on a remote branch while its own branch has no upstream', async () => {
    git('push', '-q', 'origin', 'main:shared');
    const before = git('rev-parse', 'HEAD');
    await expect(amend()).rejects.toThrow(/already on origin\/shared/);
    expect(git('rev-parse', 'HEAD')).toBe(before);
  });

  it('is refused for a commit that lies on another remote branch than the upstream', async () => {
    git('push', '-q', '-u', 'origin', 'main');
    commit('two');
    git('push', '-q', 'origin', 'main:shared');
    await expect(amend()).rejects.toThrow(/already on origin\/shared/);
  });

  it('is refused for a commit that is on the upstream', async () => {
    git('push', '-q', '-u', 'origin', 'main');
    await expect(amend()).rejects.toThrow(/already on origin\/main/);
  });

  it('is done for a commit that only this repository has', async () => {
    git('push', '-q', '-u', 'origin', 'main');
    commit('two');
    await amend();
    expect(git('log', '--format=%s')).toBe('again\none');
  });
});

describe('pushing', () => {
  it('never replaces what the remote has: diverged history is refused, with and without an upstream', async () => {
    git('push', '-q', '-u', 'origin', 'main');
    const published = gitIn(origin, 'rev-parse', 'main');
    git('commit', '-q', '--amend', '-m', 'rewritten elsewhere');
    await expect(call('push')).rejects.toThrow();
    expect(gitIn(origin, 'rev-parse', 'main')).toBe(published);
    git('branch', '--unset-upstream');
    await expect(call('push')).rejects.toThrow();
    expect(gitIn(origin, 'rev-parse', 'main')).toBe(published);
  });

  it('publishes a branch that only moved on', async () => {
    await call('push');
    commit('two');
    await call('push');
    expect(gitIn(origin, 'rev-parse', 'main')).toBe(git('rev-parse', 'HEAD'));
  });
});
