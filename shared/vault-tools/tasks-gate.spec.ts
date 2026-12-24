import { describe, expect, it } from 'vitest';
import type { SdkTaskRecord, TaskQueryProvider } from '../plugin-api';
import { vaultAccessOf, type AccessWorkspace } from './access';
import { gatedTasks, heldTask } from './tasks-gate';

/**
 * Milestone 937, review round 4 (low): one gate for the task list of every caller — the
 * Assistant's `tasks_list` and the vault tool set's (`VaultTools.tasksList`) hold back the same tasks: of a folder the
 * access does not release, of a note on the read deny list or the workspace's *Never read* list, of a conversation's own
 * record while a model outside this computer asks under a *Local only* rule, and of the app's own folders.
 */
const WORKSPACES: AccessWorkspace[] = [{ active: true, pia: { default: 'open', folders: { 'main/private': 'local' } }, sources: [{ name: 'Notes', kind: 'main', vaultId: 'v1' }] }];
const task = (path: string): SdkTaskRecord => ({ path, vaultId: 'v1', line: 1, text: path, done: false, kind: 'checkbox', heading: null, tags: [], due: null, priority: null });
const PATHS = ['open/a.md', 'private/p.md', 'chats/c.md', '.drafts/d.md', 'node_modules/pkg/readme.md', 'hidden/h.md'];
const INDEX: TaskQueryProvider = { query: async () => PATHS.map(task), setDone: async (record) => record };
const HOLD = { denyList: true, protectAppFolders: true, chatsDirOf: () => 'chats' };
// Outside this computer: the crew's access (*Allow* open, *Local only* closed) — the Assistant's hosted access holds
// *Allow* on request, so nothing would show at all.
const accessOf = (local: boolean, deny: readonly string[] = ['hidden/**']) => vaultAccessOf(WORKSPACES.map((workspace) => ({ ...workspace, deny })), local);
const shown = async (local: boolean): Promise<string[]> =>
  (await gatedTasks(INDEX, async () => accessOf(local), () => ['v1'], heldTask(HOLD)).query()).map((record) => record.path);

describe('heldTask: one gate for every task list', () => {
  it('a model outside this computer sees only the open note’s task', async () => {
    expect(await shown(false)).toEqual(['open/a.md']);
  });

  it('a local model sees the Local only note’s task and its chats, never the app’s drafts or a denied note', async () => {
    expect(await shown(true)).toEqual(['open/a.md', 'private/p.md']);
  });

  it('a call without the app-folder rule or the read deny list, and with nothing on Never read, holds back only what its access closes', async () => {
    const plain = gatedTasks(INDEX, async () => accessOf(false, []), () => ['v1'], heldTask({ chatsDirOf: () => 'chats' }));
    expect((await plain.query()).map((record) => record.path)).toEqual(['open/a.md', '.drafts/d.md', 'node_modules/pkg/readme.md', 'hidden/h.md']);
  });
});

describe('a project opened while a turn runs', () => {
  it('is none of the turn’s vaults: its tasks are not shown, also without a right', async () => {
    const index: TaskQueryProvider = { ...INDEX, query: async () => [task('open/a.md'), { ...task('b.md'), vaultId: 'opened later' }] };
    expect((await gatedTasks(index, async () => undefined, () => ['v1']).query()).map((record) => record.path)).toEqual(['open/a.md']);
  });
});

describe('folders that could not be read', () => {
  it('are told only where the reader may know of them', async () => {
    const places = ['open', 'private', 'private/deep', 'hidden', '.drafts'].map((path) => ({ vaultId: 'v1', path }));
    const index: TaskQueryProvider = { ...INDEX, unread: async () => [...places, { vaultId: 'other', path: 'x' }] };
    expect(await gatedTasks(index, async () => accessOf(false), () => ['v1'], heldTask(HOLD)).unread!()).toEqual([{ vaultId: 'v1', path: 'open' }]);
    const whole: TaskQueryProvider = { ...INDEX, unread: async () => [{ vaultId: 'v1', path: '' }] };
    expect(await gatedTasks(whole, async () => accessOf(false), () => ['v1'], heldTask(HOLD)).unread!()).toHaveLength(1);
  });
});

describe('a vault that could not be indexed', () => {
  const rights = (folders: Record<string, 'open' | 'none'> = {}) => ({ vaults: { closed: { source: 'main', pia: { default: 'none' as const, folders } } } });
  const failing: TaskQueryProvider = { ...INDEX, whenIndexed: async (vaultId) => (vaultId === undefined ? ['closed', 'open'] : [vaultId]) };
  const named = (access: ReturnType<typeof rights>, vaultId?: string) =>
    gatedTasks(failing, async () => access, () => ['closed', 'open']).whenIndexed!(vaultId);

  it('is waited for and named only where the reader may read it', async () => {
    expect(await named(rights())).toEqual(['open']);
    expect(await named(rights(), 'closed')).toEqual([]);
    expect(await named(rights({ 'main/shared': 'open' }))).toEqual(['closed', 'open']);
    expect(await gatedTasks(failing, async () => Promise.reject(new Error('unreadable')), () => ['open']).whenIndexed!()).toEqual([]);
  });
});
