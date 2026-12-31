import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { MainPluginContext } from '../../../shared/plugin-api';
import plugin from './index';

/**
 * The commands that rewrite files refuse while an open tab holds unsaved text of one of them, in the main half: a
 * caller of the plugin's channel that skips the panel's own check loses nothing either.
 */

type Tab = { readonly vaultId: string | null; readonly path: string };
type Handler = (payload: unknown) => unknown;

let root: string;
let unsaved: readonly Tab[] | null;
/** What happens while main asks the window. */
let whileAsked: () => void;

const git = (...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: root, encoding: 'utf8' });

/** Two vaults in one repository: `notes/` and `docs/`. */
async function activate(): Promise<(method: string, payload: object) => Promise<unknown>> {
  const handlers = new Map<string, Handler>();
  const vault = (id: string): object => ({ id, name: id, path: join(root, id), exists: true, active: id === 'notes' });
  await plugin.activate({
    config: { get: () => Promise.resolve(undefined) },
    app: { onWillQuit: () => () => undefined },
    ipc: { handle: (method: string, handler: Handler) => handlers.set(method, handler), emit: () => undefined },
    vault: {
      listVaults: () => Promise.resolve([vault('notes'), vault('docs')]),
      onChanged: () => () => undefined,
      managedBy: () => null,
      announceChanges: () => undefined,
      unsavedTabs: () => (whileAsked(), Promise.resolve(unsaved)),
      keepVersion: () => Promise.resolve(true),
    },
    save: { onNoteSaved: () => () => undefined },
    abilities: { register: () => () => undefined },
    i18n: { t: (key: string, params?: { path?: string }) => `${key} ${params?.path ?? ''}`.trim() },
    log: () => undefined,
  } as unknown as MainPluginContext);
  return async (method, payload) => handlers.get(method)!({ vaultId: 'notes', ...payload });
}

const read = (path: string): string => readFileSync(join(root, path), 'utf8');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'drey-git-unsaved-'));
  mkdirSync(join(root, 'notes'));
  mkdirSync(join(root, 'docs'));
  writeFileSync(join(root, 'notes/a.md'), 'one\n');
  writeFileSync(join(root, 'notes/b.md'), 'one\n');
  writeFileSync(join(root, 'docs/c.md'), 'one\n');
  git('init', '-q', '-b', 'main');
  git('config', 'core.autocrlf', 'false');
  // The plugin's own merge commits, on a machine without a git identity too.
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  git('add', '.');
  git('commit', '-q', '-m', 'one');
  git('switch', '-q', '-c', 'other');
  writeFileSync(join(root, 'docs/c.md'), 'two\n');
  git('commit', '-q', '-am', 'two');
  git('switch', '-q', 'main');
  unsaved = [];
  whileAsked = () => undefined;
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('git commands and unsaved tabs', () => {
  it('refuses every command that can rewrite the tree while a tab of the vault is unsaved', async () => {
    const call = await activate();
    writeFileSync(join(root, 'notes/a.md'), 'set aside\n');
    git('stash', 'push');
    const stash = git('rev-parse', 'stash@{0}').trim();
    writeFileSync(join(root, 'notes/a.md'), 'edited\n');
    unsaved = [{ vaultId: 'notes', path: 'b.md' }];
    for (const [method, payload] of [['checkout', { name: 'other' }], ['pull', {}], ['merge', { name: 'other' }], ['mergeAbort', {}], ['stashPush', {}], ['stashPop', { id: stash }]] as const) {
      await expect(call(method, payload), method).rejects.toThrow('git.main.unsaved_tabs b.md');
    }
    expect(git('branch', '--show-current').trim()).toBe('main');
    expect(read('notes/a.md')).toBe('edited\n');
  });

  it('counts a tab of another vault in the same repository, for what reaches that vault', async () => {
    const call = await activate();
    unsaved = [{ vaultId: 'docs', path: 'c.md' }];
    await expect(call('checkout', { name: 'other' })).rejects.toThrow('git.main.unsaved_tabs c.md');
    expect(read('docs/c.md')).toBe('one\n');
    // Stashing takes the vault's own folder only, so it may run.
    writeFileSync(join(root, 'notes/a.md'), 'edited\n');
    await call('stashPush', {});
    expect(read('notes/a.md')).toBe('one\n');
  });

  it('discards and resolves a file only when that very file has no unsaved tab', async () => {
    const call = await activate();
    writeFileSync(join(root, 'notes/a.md'), 'edited\n');
    unsaved = [{ vaultId: 'notes', path: 'a.md' }];
    await expect(call('discard', { paths: ['a.md'] })).rejects.toThrow('git.main.unsaved_tabs a.md');
    await expect(call('discard', { paths: ['.'] })).rejects.toThrow('git.main.unsaved_tabs a.md');
    await expect(call('resolve', { path: 'a.md', side: 'ours' })).rejects.toThrow('git.main.unsaved_tabs a.md');
    expect(read('notes/a.md')).toBe('edited\n');
    unsaved = [{ vaultId: 'notes', path: 'b.md' }];
    await call('discard', { paths: ['a.md'] });
    expect(read('notes/a.md')).toBe('one\n');
  });

  it('counts a file of the repository that was opened from outside any vault', async () => {
    const call = await activate();
    unsaved = [{ vaultId: null, path: join(root, 'docs', 'c.md') }];
    await expect(call('checkout', { name: 'other' })).rejects.toThrow('git.main.unsaved_tabs');
    unsaved = [{ vaultId: null, path: join(root, '..', 'elsewhere.md') }];
    await call('checkout', { name: 'other' });
    expect(read('docs/c.md')).toBe('two\n');
  });

  it("asks in the command's own turn: nothing of the repository runs between the answer and git", async () => {
    const call = await activate();
    let between: Promise<unknown> | undefined;
    whileAsked = () => void (between ??= call('branches', {}));
    await call('checkout', { name: 'other' });
    // Queued while main asked, so it ran after the switch.
    expect(await between).toContainEqual(expect.objectContaining({ name: 'other', current: true }));
  });

  it('is no conflict of a merge that is still open', async () => {
    const call = await activate();
    writeFileSync(join(root, 'docs/c.md'), 'three\n');
    git('commit', '-q', '-am', 'three');
    await call('merge', { name: 'other' });
    unsaved = [{ vaultId: 'notes', path: 'a.md' }];
    await expect(call('merge', { name: 'other' })).rejects.toThrow('git.main.unsaved_tabs a.md');
  });

  it('refuses when no window answered, and runs when nothing is unsaved', async () => {
    const call = await activate();
    unsaved = null;
    await expect(call('checkout', { name: 'other' })).rejects.toThrow('git.main.tabs_unknown');
    unsaved = [{ vaultId: '', path: 'untitled.md' }];
    await call('checkout', { name: 'other' });
    expect(read('docs/c.md')).toBe('two\n');
  });
});
