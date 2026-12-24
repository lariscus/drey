// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi, OpenDocumentInfo } from '../../../shared/plugin-api/renderer';
import type { GitChange, VaultGitState } from '../shared/status.js';
import { createRepoCommands, type RepoCommands } from './repo-commands.js';
import { createRepoSession, type RepoSession } from './repo-session.js';

/** The commands over a fake host: what is asked, and what reaches main. The dialogs answer with `clicks`, in order. */

const change = (path: string): GitChange => ({ path, kind: 'modified' });
const repo = (over: object = {}): VaultGitState =>
  ({
    vaultId: 'v', state: 'ok', root: '/repo', prefix: '', stagedOutside: 0, conflictsOutside: [], operation: null, fetchedAt: null, stashCount: 0, hasRemote: true,
    managedBy: null, subPath: '', discovered: false,
    status: { branch: 'main', head: 'abc', upstream: null, ahead: 0, behind: 0, staged: [change('a.md')], unstaged: [], conflicts: [] },
    ...over,
  }) as VaultGitState;

let docs: OpenDocumentInfo[];
let clicks: string[];
let markers: string[];
let calls: Array<[string, Record<string, unknown>]>;
let saved: Array<[string, unknown]>;
/** What a save does to the tab; a cancelled one leaves it dirty. */
let onSave: (doc: OpenDocumentInfo) => void;
let session: RepoSession;
let commands: RepoCommands;

const doc = (vaultId: string, path = 'a.md'): OpenDocumentInfo =>
  ({ vaultId, path, name: path, kind: 'text', dirty: true }) as unknown as OpenDocumentInfo;

beforeEach(() => {
  document.body.innerHTML = '';
  [docs, clicks, markers, calls, saved] = [[], [], [], [], []];
  onSave = (which) => Object.assign(which, { dirty: false });
  const api = {
    ui: {
      refreshStatus: vi.fn(), setFileDecorations: vi.fn(), showMessage: vi.fn(() => Promise.resolve()),
      showModal: (build: (box: HTMLElement) => void) => {
        const box = document.createElement('div');
        document.body.append(box);
        build(box);
        const wanted = clicks.shift();
        queueMicrotask(() => [...box.querySelectorAll('button')].find((b) => b.textContent === wanted)?.click());
        return () => box.remove();
      },
    },
    vault: { listVaults: () => Promise.resolve([{ id: 'v', name: 'v' }]) },
    documents: {
      active: () => null,
      list: () => docs,
      save: (path: string, options?: { vaultId?: string }) => {
        saved.push([path, options]);
        // As the host does it: without a vault, the first tab with that path.
        const hit = docs.find((d) => d.path === path && (options?.vaultId === undefined || d.vaultId === options.vaultId));
        if (hit !== undefined) {
          onSave(hit);
        }
        return Promise.resolve();
      },
    },
    backend: {
      on: vi.fn(),
      invoke: (method: string, payload: Record<string, unknown>) => {
        calls.push([method, payload]);
        return Promise.resolve(method === 'conflictMarkers' ? markers : session.state.vaults);
      },
    },
    i18n: { t: (key: string) => key },
  } as unknown as DreyPluginApi;
  session = createRepoSession(api);
  session.applyStates([repo()]);
  session.state.drafts.set('v', 'message');
  commands = createRepoCommands(api, session);
});

const sent = (method: string): Array<Record<string, unknown>> => calls.filter(([name]) => name === method).map(([, payload]) => payload);

describe('Save all and commit', () => {
  it("saves this vault's tab, not one of the same path elsewhere", async () => {
    docs = [doc('other'), doc('v')];
    clicks = ['git.cmd.commit.save_all'];
    await commands.commit();
    expect(saved).toEqual([['a.md', { vaultId: 'v' }]]);
    expect(docs.map((d) => d.dirty)).toEqual([true, false]);
    expect(sent('commit')).toHaveLength(1);
  });

  it('commits nothing when a save was cancelled', async () => {
    docs = [doc('v')];
    onSave = () => undefined;
    clicks = ['git.cmd.commit.save_all'];
    await commands.commit();
    expect(sent('commit')).toEqual([]);
    expect(session.state.drafts.get('v')).toBe('message');
  });
});

describe('amending', () => {
  it('does not begin in a repository a plugin manages, and says who does; what is on can be stopped', async () => {
    session.applyStates([repo({ managedBy: 'Crew' })]);
    await commands.toggleAmend();
    expect(session.state.amend).toBe(false);
    session.state.amend = true;
    await commands.toggleAmend();
    expect(session.state.amend).toBe(false);
  });
});

describe('staging', () => {
  it('asks before a file with conflict markers counts as resolved', async () => {
    markers = ['a.md'];
    clicks = ['git.dialog.cancel'];
    await commands.stage(['a.md']);
    expect(sent('stage')).toEqual([]);
    clicks = ['git.cmd.markers.confirm'];
    await commands.stage(['a.md']);
    expect(sent('stage')).toEqual([{ vaultId: 'v', subPath: '', paths: ['a.md'], allowMarkers: true }]);
  });

  it('does not count a conflicted file as resolved while its tab is unsaved', async () => {
    session.applyStates([repo({ status: { ...(repo() as { status: object }).status, conflicts: [change('a.md')] } })]);
    docs = [doc('v')];
    await commands.stage(['a.md']);
    expect(sent('stage')).toEqual([]);
  });

  it('stages without a question otherwise', async () => {
    await commands.stage([]);
    expect(sent('stage')).toEqual([{ vaultId: 'v', subPath: '', paths: [], allowMarkers: false }]);
  });
});

describe('a merge with a conflict outside the vault', () => {
  it('is not sent, and keeps the message', async () => {
    session.applyStates([repo({ operation: { kind: 'merge', source: 'other' }, conflictsOutside: ['docs/c.md'] })]);
    await commands.commit();
    expect(sent('commit')).toEqual([]);
    expect(session.state.drafts.get('v')).toBe('message');
  });
});

describe('a merge in a managed vault', () => {
  it('can be completed; an ordinary commit cannot', async () => {
    session.applyStates([repo({ managedBy: 'Crew' })]);
    await commands.commit();
    expect(sent('commit')).toEqual([]);
    session.applyStates([repo({ managedBy: 'Crew', operation: { kind: 'merge', source: 'other' } })]);
    await commands.commit();
    expect(sent('commit')).toHaveLength(1);
  });
});
