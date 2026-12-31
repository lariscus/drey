import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MainPluginContext } from '../../../shared/plugin-api';
import type { VaultGitState } from '../shared/status';
import plugin from './index';

/** A merge or rebase that stopped at a conflict in the vault `notes/` and at one beside it, over real git. */

type Handler = (payload: unknown) => unknown;
type OkState = Extract<VaultGitState, { state: 'ok' }>;

let repo: string;
let unsaved: { vaultId: string; path: string }[];

const git = (...args: string[]): string => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (path: string, text: string): void => writeFileSync(join(repo, path), text);
const subjects = (): string[] => git('log', '--format=%s').trim().split('\n');

async function activate(): Promise<(method: string, payload?: object) => Promise<unknown>> {
  const handlers = new Map<string, Handler>();
  await plugin.activate({
    config: { get: () => Promise.resolve(undefined) },
    app: { onWillQuit: () => () => undefined },
    ipc: { handle: (method: string, handler: Handler) => handlers.set(method, handler), emit: () => undefined },
    vault: {
      listVaults: () => Promise.resolve([{ id: 'notes', name: 'notes', path: join(repo, 'notes'), exists: true, active: true }]),
      onChanged: () => () => undefined,
      managedBy: () => null,
      announceChanges: () => 0,
      announceFileChanges: () => 0,
      unsavedTabs: () => Promise.resolve(unsaved),
    },
    save: { onNoteSaved: () => () => undefined },
    abilities: { register: () => () => undefined },
    i18n: { t: (key: string, params?: { files?: string; path?: string }) => `${key} ${params?.files ?? params?.path ?? ''}`.trim() },
    log: () => undefined,
  } as unknown as MainPluginContext);
  return async (method, payload = {}) => handlers.get(method)!({ vaultId: 'notes', ...payload });
}

/** The pull stops; the conflict inside the vault is settled with the owner's version. */
async function stopped(rebase: boolean): Promise<(method: string, payload?: object) => Promise<unknown>> {
  git('config', 'pull.rebase', String(rebase));
  const call = await activate();
  await call('pull').catch(() => undefined);
  await call('resolve', { path: 'a.md', side: 'ours' });
  return call;
}

const stateOf = (states: unknown): OkState => (states as OkState[])[0];

beforeEach(() => {
  repo = realpathSync.native(mkdtempSync(join(tmpdir(), 'drey-git-outside-')));
  unsaved = [];
  mkdirSync(join(repo, 'notes'));
  mkdirSync(join(repo, 'docs'));
  git('init', '-q', '-b', 'main');
  for (const [key, value] of [['core.autocrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.com'], ['commit.gpgsign', 'false']]) {
    git('config', key, value);
  }
  const both = (text: string, message: string): void => {
    write('notes/a.md', text);
    write('docs/c.md', text);
    git('add', '.');
    git('commit', '-q', '-m', message);
  };
  both('one\n', 'one');
  git('switch', '-q', '-c', 'incoming');
  both('incoming\n', 'incoming');
  git('switch', '-q', 'main');
  both('mine\n', 'mine');
  git('config', 'branch.main.remote', '.');
  git('config', 'branch.main.merge', 'refs/heads/incoming');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe.each([['rebase', true], ['merge', false]] as const)('a %s with a conflict beside the vault', (kind, rebase) => {
  it('is not finished before that one is settled, and says which file it is', async () => {
    const call = await stopped(rebase);
    const state = stateOf(await call('status', { refresh: true }));
    expect(state.operation?.kind).toBe(kind);
    expect(state.status.conflicts).toEqual([]);
    expect(state.conflictsOutside).toEqual(['docs/c.md']);
    const before = subjects();
    await expect(call('commit', { message: 'settled' })).rejects.toThrow('git.conflicts_outside docs/c.md');
    expect(subjects()).toEqual(before);

    write('docs/c.md', 'both\n');
    git('add', 'docs/c.md');
    const after = stateOf(await call('commit', { message: 'settled' }));
    expect(after.operation).toBeNull();
    expect(after.conflictsOutside).toEqual([]);
    expect(subjects()[0]).toBe('settled');
  });
});

describe('a rebase that cannot go on', () => {
  it('asks for unsaved tabs before it commits', async () => {
    const call = await stopped(true);
    git('add', 'docs/c.md');
    const before = subjects();
    unsaved = [{ vaultId: 'notes', path: 'b.md' }];
    await expect(call('commit', { message: 'settled' })).rejects.toThrow('git.main.unsaved_tabs b.md');
    expect(subjects()).toEqual(before);
    unsaved = [];
    await call('commit', { message: 'settled' });
    expect(subjects()[0]).toBe('settled');
  });

  it('reports a commit that a hook refused', async () => {
    const call = await stopped(true);
    git('add', 'docs/c.md');
    writeFileSync(join(repo, '.git/hooks/pre-commit'), '#!/bin/sh\necho no >&2\nexit 1\n', { mode: 0o755 });
    await expect(call('commit', { message: 'settled' })).rejects.toThrow('no');
    expect(stateOf(await call('status', { refresh: true })).operation?.kind).toBe('rebase');
  });
});
