// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, FilesRootItem, OpenDocumentInfo } from '../../../shared/plugin-api/renderer';
import type { GitBranch, GitChange, VaultGitState } from '../shared/status.js';
import { filesMenu, showBranches } from './files-rows.js';
import { closeBranchMenu } from './picker-branch.js';
import { createRepoCommands, type RepoCommands } from './repo-commands.js';
import { createRepoSession, type RepoSession } from './repo-session.js';

/** What Git shows in the Files panel, over a fake host. */

const change = (path: string, kind: GitChange['kind'] = 'modified'): GitChange => ({ path, kind });
const status = (over: object = {}): object => ({ branch: 'main', head: 'abc', upstream: 'origin/main', ahead: 2, behind: 1, staged: [], unstaged: [], conflicts: [], ...over });
const repo = (over: object = {}): VaultGitState =>
  ({
    vaultId: 'v', state: 'ok', root: '/repo', prefix: '', stagedOutside: 0, conflictsOutside: [], operation: null, fetchedAt: null, stashCount: 0, hasRemote: true,
    managedBy: null, subPath: '', discovered: false, status: status(), ...over,
  }) as VaultGitState;

const BRANCHES: readonly GitBranch[] = [
  { name: 'main', remote: false, current: true, folder: '/repo' },
  { name: 't/seed', remote: false, current: false, folder: '/trees/seed' },
  { name: 'topic', remote: false, current: false },
];

let docs: OpenDocumentInfo[];
let items: Map<string, FilesRootItem>;
let calls: Array<[string, Record<string, unknown>]>;
let session: RepoSession;
let commands: RepoCommands;
let api: DreyPluginApi;

beforeEach(() => {
  closeBranchMenu();
  document.body.innerHTML = '';
  [docs, items, calls] = [[], new Map(), []];
  api = {
    ui: { refreshStatus: vi.fn(), setFileDecorations: vi.fn(), showMessage: vi.fn(() => Promise.resolve()), showDiff: vi.fn(() => Promise.resolve()), icon: () => document.createElement('i'), holdOverlay: vi.fn(() => () => undefined) },
    files: {
      setRootItem: (vaultId: string, item: FilesRootItem | null) => void (item === null ? items.delete(vaultId) : items.set(vaultId, item)),
      branchTitles: () => new Map([['t/seed', 'Plant the seed']]),
    },
    vault: { listVaults: () => Promise.resolve([{ id: 'v', name: 'v' }]) },
    documents: { active: () => null, list: () => docs },
    backend: {
      on: vi.fn(),
      invoke: (method: string, payload: Record<string, unknown>) => {
        calls.push([method, payload]);
        return Promise.resolve(method === 'branches' ? BRANCHES : method === 'fileAt' ? { content: String(payload['rev']), binary: false } : session.state.vaults);
      },
    },
    i18n: { t: (key: string) => key },
  } as unknown as DreyPluginApi;
  session = createRepoSession(api);
  commands = createRepoCommands(api, session);
});

/** The rows of a file's menu: the label, and why it is grey. */
const menuOf = (path: string, type: 'file' | 'directory' = 'file'): Array<[string, string | null]> =>
  filesMenu(api, session, commands, { vaultId: 'v', vaultName: 'v', path, type }).map((item) => [item.label, item.disabled === true ? (item.title ?? '') : null]);

describe("the branch on a repository's row", () => {
  it('says the branch that is checked out and what waits, as far as this device knows', () => {
    session.applyStates([repo(), repo({ subPath: 'lib', discovered: true })]);
    const stop = showBranches(api, session);
    expect(items.get('v')).toMatchObject({ text: 'main', detail: '↑2 ↓1' });
    session.applyStates([repo({ status: status({ branch: 'topic', ahead: 0, behind: 0 }) })]);
    expect(items.get('v')).toMatchObject({ text: 'topic', detail: '' });
    session.applyStates([{ vaultId: 'v', state: 'not-a-repo' }]);
    expect(items.size).toBe(0);
    stop();
    expect(calls).toEqual([]);
  });

  it('opens one menu, which a second click closes; a ticket leads to its folder', async () => {
    session.applyStates([repo()]);
    showBranches(api, session);
    const anchor = document.body.appendChild(document.createElement('span'));
    const open = async (): Promise<void> => {
      items.get('v')!.open(anchor);
      await vi.waitFor(() => expect(document.querySelectorAll('.git-branch-menu')).toHaveLength(1));
    };
    await open();
    items.get('v')!.open(anchor);
    expect(document.querySelector('.git-branch-menu')).toBeNull();
    await open();
    const rows = [...document.querySelectorAll<HTMLButtonElement>('.git-branch')];
    expect(rows.map((row) => row.querySelector('.name')?.textContent)).toEqual(['main', 'topic', 'Plant the seed', 'git.branch_picker.open_folder']);
    rows[2]!.click(); // checked out in its own folder: grey
    expect(document.querySelector('.git-branch-menu')).not.toBeNull();
    rows[3]!.click();
    expect(document.querySelector('.git-branch-menu')).toBeNull();
    expect(calls.at(-1)).toEqual(['openBranchFolder', { vaultId: 'v', name: 't/seed' }]);
  });

  it('switches the folder it stands on, not the one the panel shows', async () => {
    session.applyStates([repo({ vaultId: 'shown' }), repo()]);
    showBranches(api, session);
    items.get('v')!.open(document.body.appendChild(document.createElement('span')));
    await vi.waitFor(() => expect(document.querySelector('.git-branch-menu')).not.toBeNull());
    document.querySelectorAll<HTMLButtonElement>('.git-branch')[1]!.click();
    await vi.waitFor(() => expect(calls.at(-1)).toEqual(['checkout', { vaultId: 'v', name: 'topic', remote: false }]));
    expect(session.state.current).toBe('shown');
  });
});

describe("a file's context menu", () => {
  const [compare, history, discard] = ['git.files.compare', 'git.menu.history', 'git.files.discard'];

  it('offers all three on a changed file', () => {
    session.applyStates([repo({ status: status({ unstaged: [change('a.md')] }) })]);
    expect(menuOf('a.md')).toEqual([[compare, null], [history, null], [discard, null]]);
  });

  it('greys what does nothing and says why', () => {
    session.applyStates([repo({ status: status({ staged: [change('s.md')], unstaged: [change('n.md', 'untracked')], conflicts: [change('c.md', 'conflict')] }) })]);
    expect(menuOf('same.md')).toEqual([[compare, 'git.files.no_changes'], [history, null], [discard, 'git.files.no_changes']]);
    expect(menuOf('s.md')).toEqual([[compare, null], [history, null], [discard, 'git.files.staged_only']]);
    expect(menuOf('n.md')).toEqual([[compare, 'git.files.untracked'], [history, 'git.files.untracked'], [discard, null]]);
    expect(menuOf('c.md')[2]).toEqual([discard, 'git.files.conflict']);
    session.applyStates([repo({ managedBy: 'Crew', status: status({ unstaged: [change('a.md')] }) })]);
    expect(menuOf('a.md')[2]).toEqual([discard, 'git.files.managed']);
    session.state.readOnly = new Set(['v']);
    expect(menuOf('a.md')[2]).toEqual([discard, 'git.files.read_only']);
    expect(menuOf('', 'directory')).toEqual([['git.files.switch', 'git.files.read_only']]);
  });

  it('shows nothing where there is no repository, and only the branch on the row of the folder', () => {
    session.applyStates([{ vaultId: 'v', state: 'not-a-repo' }]);
    expect(menuOf('a.md')).toEqual([]);
    expect(menuOf('', 'directory')).toEqual([]);
    session.applyStates([repo()]);
    expect(menuOf('', 'directory')).toEqual([['git.files.switch', null]]);
    expect(menuOf('src', 'directory')).toEqual([]);
  });

  it('compares the text on screen with the last commit, under the name it had there', async () => {
    session.applyStates([repo({ status: status({ staged: [{ path: 'b.md', kind: 'renamed', origPath: 'a.md' }] }) })]);
    docs = [{ vaultId: 'v', path: 'b.md', kind: 'text', dirty: true, buffer: 'typed' } as unknown as OpenDocumentInfo];
    const [own] = session.okVaults();
    await commands.compareWithHead(own!, 'b.md');
    expect(calls).toEqual([['fileAt', { vaultId: 'v', subPath: '', path: 'a.md', rev: 'head' }]]);
    expect(api.ui.showDiff).toHaveBeenCalledWith(expect.objectContaining({ path: 'b.md', before: 'head', after: 'typed' }));
  });
});
