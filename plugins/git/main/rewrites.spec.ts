import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MainPluginContext } from '../../../shared/plugin-api';
import type { GitStash, VaultGitState } from '../shared/status';
import plugin from './index';

/**
 * What the commands do to files, over real git: which vaults hear of a rewrite, when a conflicted file may be removed,
 * and a pull set to rebase that stops at a conflict. One repository `repo` with two vaults in it, below a parent vault.
 */

type Handler = (payload: unknown) => unknown;
interface Announced { readonly vaultId: string; readonly changedPaths?: readonly string[]; readonly deletedPaths?: readonly string[] }
type OkState = Extract<VaultGitState, { state: 'ok' }>;

let home: string;
let repo: string;
let announced: Announced[];
let outside: string[];
let managed: string | null;
let fire: (event: object) => void;

const gitIn = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const git = (...args: string[]): string => gitIn(repo, ...args);
const read = (path: string): string => readFileSync(join(repo, path), 'utf8');
const write = (path: string, text: string): void => writeFileSync(join(repo, path), text);

async function activate(ids: readonly string[]): Promise<(method: string, payload?: object) => Promise<unknown>> {
  const folders: Record<string, string> = { parent: home, notes: join(repo, 'notes'), docs: join(repo, 'docs'), plain: join(home, 'plain'), linked: join(home, 'door', 'notes') };
  const handlers = new Map<string, Handler>();
  await plugin.activate({
    config: { get: () => Promise.resolve(undefined) },
    app: { onWillQuit: () => () => undefined },
    ipc: { handle: (method: string, handler: Handler) => handlers.set(method, handler), emit: () => undefined },
    vault: {
      listVaults: () => Promise.resolve(ids.map((id) => ({ id, name: id, path: folders[id], exists: true, active: false }))),
      onChanged: (cb: (event: object) => void) => ((fire = cb), () => undefined),
      managedBy: () => managed,
      announceChanges: (changes: Announced) => announced.push(changes),
      announceFileChanges: (changes: { changedPaths: readonly string[]; deletedPaths: readonly string[] }) =>
        outside.push(...changes.changedPaths, ...changes.deletedPaths),
      unsavedTabs: () => Promise.resolve([]),
    },
    save: { onNoteSaved: () => () => undefined },
    abilities: { register: () => () => undefined },
    i18n: { t: (key: string) => key },
    log: () => undefined,
  } as unknown as MainPluginContext);
  return async (method, payload = {}) => handlers.get(method)!({ vaultId: 'notes', ...payload });
}

const stateOf = (states: unknown, vaultId: string): OkState => (states as OkState[]).find((s) => s.vaultId === vaultId)!;

function init(folder: string): void {
  mkdirSync(folder, { recursive: true });
  gitIn(folder, 'init', '-q', '-b', 'main');
  for (const [key, value] of [['core.autocrlf', 'false'], ['user.name', 'Test'], ['user.email', 'test@example.com'], ['pull.rebase', 'true']]) {
    gitIn(folder, 'config', key, value);
  }
}

beforeEach(() => {
  home = realpathSync.native(mkdtempSync(join(tmpdir(), 'drey-git-rewrites-')));
  repo = join(home, 'repo');
  announced = [];
  outside = [];
  managed = null;
  init(repo);
  mkdirSync(join(repo, 'notes'));
  mkdirSync(join(repo, 'docs'));
  mkdirSync(join(home, 'plain'));
  write('notes/a.md', 'one\n');
  write('docs/c.md', 'one\n');
  git('add', '.');
  git('commit', '-q', '-m', 'one');
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

/** `other` holds "incoming" (or no file at all), `main` holds "mine". */
function diverge(incoming: string | null = 'incoming\n'): void {
  git('switch', '-q', '-c', 'other');
  if (incoming === null) {
    git('rm', '-q', 'notes/a.md');
  } else {
    write('notes/a.md', incoming);
  }
  git('commit', '-q', '-am', 'incoming');
  git('switch', '-q', 'main');
  write('notes/a.md', 'mine\n');
  git('commit', '-q', '-am', 'mine');
}

describe('who hears of rewritten files', () => {
  it('names the files to every vault that shows them, and only to those', async () => {
    git('switch', '-q', '-c', 'other');
    write('docs/c.md', 'two\n');
    git('rm', '-q', 'notes/a.md');
    git('commit', '-q', '-am', 'two');
    git('switch', '-q', 'main');
    const call = await activate(['notes', 'docs', 'parent', 'plain']);
    await call('checkout', { name: 'other' });
    expect(announced).toEqual([
      { vaultId: 'notes', changedPaths: [], deletedPaths: ['a.md'] },
      { vaultId: 'docs', changedPaths: ['c.md'], deletedPaths: [] },
      { vaultId: 'parent', changedPaths: ['repo/docs/c.md'], deletedPaths: ['repo/notes/a.md'] },
    ]);
  });

  it('names them too to a vault that is reached over a link and whose folder the command took away', async () => {
    symlinkSync(repo, join(home, 'door'), 'junction');
    git('switch', '-q', '-c', 'other');
    git('rm', '-q', 'notes/a.md');
    git('commit', '-q', '-am', 'two');
    git('switch', '-q', 'main');
    const call = await activate(['notes', 'linked']);
    await call('checkout', { name: 'other' });
    expect(existsSync(join(repo, 'notes'))).toBe(false);
    expect(announced).toContainEqual({ vaultId: 'linked', changedPaths: [], deletedPaths: ['a.md'] });
  });

  it('tells every vault in the repository when a command stopped half-way', async () => {
    diverge();
    const call = await activate(['notes', 'docs', 'plain']);
    await call('merge', { name: 'other' });
    expect(announced).toEqual([{ vaultId: 'notes' }, { vaultId: 'docs' }]);
  });

  it('brings the status of the other vault up to date after a commit', async () => {
    const call = await activate(['notes', 'docs']);
    write('notes/a.md', 'two\n');
    git('add', '.');
    expect(stateOf(await call('status', { refresh: true }), 'docs').stagedOutside).toBe(1);
    expect(stateOf(await call('commit', { message: 'two' }), 'docs').stagedOutside).toBe(0);
  });
});

describe('a file outside every vault', () => {
  it('is named too, since it can be open as well', async () => {
    write('readme.txt', 'one\n');
    git('add', '.');
    git('commit', '-q', '-m', 'readme');
    git('switch', '-q', '-c', 'other');
    write('readme.txt', 'two\n');
    write('notes/a.md', 'two\n');
    git('commit', '-q', '-am', 'two');
    git('switch', '-q', 'main');
    const call = await activate(['notes']);
    await call('checkout', { name: 'other' });
    expect(outside.map((file) => file.split('\\').join('/'))).toEqual([join(repo, 'readme.txt').split('\\').join('/')]);
  });
});

describe('the cached status', () => {
  it('lists a found repository beside a vault of its own, also while a new round is due', async () => {
    init(join(home, 'plain', 'found'));
    const call = await activate(['notes', 'plain']);
    await call('status', { refresh: true });
    const folders = async (): Promise<string[]> => ((await call('status')) as OkState[]).map((s) => `${s.vaultId}:${s.subPath}`);
    expect(await folders()).toEqual(['notes:', 'plain:found']);
    fire({ kind: 'refresh' });
    expect(await folders()).toEqual(['notes:', 'plain:found']);
  });
});

describe('settling a conflicted file', () => {
  it('leaves the conflict as it is when git fails for another reason than a deletion', async () => {
    diverge();
    const call = await activate(['notes']);
    await call('merge', { name: 'other' });
    // Any failure of the checkout will do, a locked index included.
    write('.git/info/attributes', '*.md filter=broken\n');
    git('config', 'filter.broken.smudge', 'false');
    git('config', 'filter.broken.required', 'true');
    await expect(call('resolve', { path: 'a.md', side: 'ours' })).rejects.toThrow();
    // Still a conflict with both versions: neither removed nor settled.
    expect(git('ls-files', '--unmerged').trim().split('\n')).toHaveLength(3);
  });

  it('removes the file when the chosen side deleted it', async () => {
    diverge(null);
    const call = await activate(['notes']);
    await call('merge', { name: 'other' });
    const states = await call('resolve', { path: 'a.md', side: 'theirs' });
    expect(existsSync(join(repo, 'notes/a.md'))).toBe(false);
    expect(stateOf(states, 'notes').status.conflicts).toEqual([]);
  });

  it('refuses a file that is no longer in conflict', async () => {
    const call = await activate(['notes']);
    write('notes/a.md', 'edited\n');
    await expect(call('resolve', { path: 'a.md', side: 'ours' })).rejects.toThrow('git.main.no_conflict');
    expect(read('notes/a.md')).toBe('edited\n');
  });
});

describe('marking a conflicted file as resolved', () => {
  const conflict = async (): Promise<(method: string, payload?: object) => Promise<unknown>> => {
    diverge();
    const call = await activate(['notes']);
    await call('merge', { name: 'other' });
    return call;
  };
  const open = (): string => git('ls-files', '--unmerged').trim();

  it('is refused while the file still holds the markers, named or among all changes', async () => {
    const call = await conflict();
    await expect(call('stage', { paths: ['a.md'] })).rejects.toThrow('git.main.markers_left');
    await expect(call('stage', { paths: [] })).rejects.toThrow('git.main.markers_left');
    expect(open()).not.toBe('');
    expect(await call('conflictMarkers', { paths: [] })).toEqual(['a.md']);
  });

  it('goes through once they are gone, or when the owner said so', async () => {
    const call = await conflict();
    await call('stage', { paths: ['a.md'], allowMarkers: true });
    expect(open()).toBe('');
    git('merge', '--abort');
    await call('merge', { name: 'other' });
    write('notes/a.md', 'both\n');
    expect(await call('conflictMarkers', { paths: ['a.md'] })).toEqual([]);
    await call('stage', { paths: ['a.md'] });
    expect(open()).toBe('');
  });

  it('asks nothing about a file in no conflict that only shows such lines', async () => {
    const call = await activate(['notes']);
    write('notes/a.md', '<<<<<<< an example\n');
    await call('stage', { paths: [] });
    expect(git('diff', '--cached', '--name-only').trim()).toBe('notes/a.md');
  });
});

describe('a merge in a vault a plugin manages', () => {
  it('can be finished here, and nothing else can be staged or committed', async () => {
    diverge();
    managed = 'Crew';
    const call = await activate(['notes']);
    await call('merge', { name: 'other' });
    write('notes/a.md', 'both\n');
    write('notes/new.md', 'new\n');
    await expect(call('stage', { paths: ['new.md'] })).rejects.toThrow('Managed by Crew');
    await expect(call('stage', { paths: [] })).rejects.toThrow('Managed by Crew');
    await expect(call('commit', { message: '', push: true })).rejects.toThrow('Managed by Crew');
    await call('stage', { paths: ['a.md'] });
    const after = stateOf(await call('commit', { message: '' }), 'notes');
    expect(after.operation).toBeNull();
    write('notes/a.md', 'more\n');
    await expect(call('stage', { paths: ['a.md'] })).rejects.toThrow('Managed by Crew');
    await expect(call('commit', { message: 'more' })).rejects.toThrow('Managed by Crew');
  });
});

describe('a stash', () => {
  /** Two stashes, the list read, then another program makes a third. */
  async function shifted(): Promise<{ call: (method: string, payload?: object) => Promise<unknown>; older: GitStash }> {
    write('notes/a.md', 'older\n');
    git('stash', 'push', '-q', '-m', 'older');
    write('notes/a.md', 'newer\n');
    git('stash', 'push', '-q', '-m', 'newer');
    const call = await activate(['notes']);
    const older = ((await call('stashList')) as GitStash[])[1];
    write('notes/a.md', 'foreign\n');
    git('stash', 'push', '-q', '-m', 'foreign');
    return { call, older };
  }
  const left = (): string[] => git('stash', 'list', '--format=%gs').trim().split('\n');

  it('is deleted by what it is, not by its place in the list', async () => {
    const { call, older } = await shifted();
    await call('stashDrop', { id: older.id });
    expect(left()).toEqual(['On main: foreign', 'On main: newer']);
    await expect(call('stashDrop', { id: older.id })).rejects.toThrow('git.main.stash_gone');
    expect(left()).toHaveLength(2);
  });

  it('is applied and removed by what it is', async () => {
    const { call, older } = await shifted();
    await call('stashPop', { id: older.id });
    expect(read('notes/a.md')).toBe('older\n');
    expect(left()).toEqual(['On main: foreign', 'On main: newer']);
  });

  it('stays when applying it stops at a conflict', async () => {
    const { call, older } = await shifted();
    write('notes/a.md', 'committed\n');
    git('commit', '-q', '-am', 'committed');
    await expect(call('stashPop', { id: older.id })).rejects.toThrow();
    expect(left()).toHaveLength(3);
    expect(announced).toEqual([{ vaultId: 'notes' }]);
  });
});

describe('a linked worktree', () => {
  it('shows its open merge and the last fetch, also one the main checkout made', async () => {
    diverge();
    git('remote', 'add', 'origin', repo);
    const tree = join(home, 'plain', 'tree');
    git('worktree', 'add', '-q', '-b', 'side', tree, 'main');
    const call = await activate(['plain']);
    git('fetch', '-q', 'origin');
    try {
      gitIn(tree, 'merge', '-q', 'other');
    } catch {
      // stops at the conflict
    }
    const state = stateOf(await call('status', { refresh: true }), 'plain');
    expect(state.operation?.kind).toBe('merge');
    expect(state.fetchedAt).not.toBeNull();
  });
});

describe('a folder git refuses to read', () => {
  it('keeps the reason beside the ordinary "no repository"', async () => {
    writeFileSync(join(home, 'plain', '.git'), 'gitdir: C:/nowhere/at/all\n');
    const call = await activate(['plain']);
    // The words are those of the installed git, and versions differ.
    expect(await call('status', { refresh: true })).toEqual([
      { vaultId: 'plain', state: 'not-a-repo', detail: expect.stringMatching(/^(?:not a git repository|gitfile does not point to a valid repository): /i) as string },
    ]);
    rmSync(join(home, 'plain', '.git'));
    expect(await call('status', { refresh: true, relocate: true })).toEqual([{ vaultId: 'plain', state: 'not-a-repo' }]);
    rmSync(join(home, 'plain'), { recursive: true });
  });
});

describe('a pull set to rebase that stops at a conflict', () => {
  /** `main` follows `origin/main`, which moved on; both changed the same line. */
  async function stopped(): Promise<(method: string, payload?: object) => Promise<unknown>> {
    diverge();
    git('update-ref', 'refs/heads/incoming', 'other');
    git('remote', 'add', 'origin', repo);
    git('config', 'branch.main.remote', '.');
    git('config', 'branch.main.merge', 'refs/heads/incoming');
    const call = await activate(['notes']);
    await expect(call('pull')).rejects.toThrow();
    return call;
  }

  it('is shown as a rebase of the branch, and aborted', async () => {
    const call = await stopped();
    const state = stateOf(await call('status', { refresh: true }), 'notes');
    expect(state.operation).toEqual({ kind: 'rebase', source: 'main' });
    expect(state.status.conflicts).toHaveLength(1);
    const after = stateOf(await call('mergeAbort'), 'notes');
    expect(after.operation).toBeNull();
    expect(after.status.branch).toBe('main');
    expect(read('notes/a.md')).toBe('mine\n');
  });

  it('keeps the version the button names, and a commit goes on with it', async () => {
    const call = await stopped();
    await expect(call('commit', { message: '' })).rejects.toThrow('git.main.rebase_conflicts');
    await call('resolve', { path: 'a.md', side: 'ours' });
    expect(read('notes/a.md')).toBe('mine\n');
    const after = stateOf(await call('commit', { message: '' }), 'notes');
    expect(after.operation).toBeNull();
    expect(after.status.branch).toBe('main');
    expect(git('log', '--format=%s').trim().split('\n')).toEqual(['mine', 'incoming', 'one']);
  });

  it('is over too when the incoming version leaves nothing to commit', async () => {
    const call = await stopped();
    await call('resolve', { path: 'a.md', side: 'theirs' });
    const after = stateOf(await call('commit', { message: 'unused' }), 'notes');
    expect(after.operation).toBeNull();
    expect(read('notes/a.md')).toBe('incoming\n');
  });

  it('takes the message that was typed', async () => {
    const call = await stopped();
    await call('resolve', { path: 'a.md', side: 'ours' });
    await call('commit', { message: 'mine, settled' });
    expect(git('log', '-1', '--format=%s').trim()).toBe('mine, settled');
  });
});
