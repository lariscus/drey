// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { VaultGitState } from '../shared/status.js';
import { openRepoActions } from './menu-actions.js';
import type { RepoCommands } from './repo-commands.js';
import { createRepoSession, type RepoSession } from './repo-session.js';

const repo = (managedBy: string | null): VaultGitState =>
  ({
    vaultId: 'v', state: 'ok', root: '/repo', prefix: '', stagedOutside: 0, conflictsOutside: [], operation: null, fetchedAt: null, stashCount: 0, hasRemote: true,
    managedBy, subPath: '', discovered: false,
    status: { branch: 'main', head: 'abc', upstream: null, ahead: 0, behind: 0, staged: [], unstaged: [], conflicts: [] },
  }) as VaultGitState;

const api = {
  ui: { refreshStatus: vi.fn(), setFileDecorations: vi.fn(), icon: () => document.createElement('i'), holdOverlay: () => () => undefined },
  vault: { listVaults: () => Promise.resolve([{ id: 'v', name: 'v' }]) },
  documents: { active: () => null, list: () => [] },
  backend: { on: vi.fn(), invoke: vi.fn(() => Promise.resolve([])) },
  i18n: { t: (key: string) => key },
} as unknown as DreyPluginApi;

let session: RepoSession;

function row(label: string): HTMLButtonElement | undefined {
  document.body.innerHTML = '';
  const anchor = document.createElement('button');
  document.body.append(anchor);
  openRepoActions(api, session, {} as RepoCommands, anchor);
  return [...document.querySelectorAll<HTMLButtonElement>('.git-menu-item')].find((one) => one.querySelector('.label')?.textContent === label);
}

beforeEach(() => {
  session = createRepoSession(api);
});

describe('the actions menu of a repository', () => {
  it('offers to amend in an own one, not in one a plugin manages', () => {
    session.applyStates([repo(null)]);
    expect(row('git.menu.amend')?.disabled).toBe(false);
    session.applyStates([repo('Crew')]);
    expect(row('git.menu.amend')?.disabled).toBe(true);
  });

  it('lets an amend that is on be stopped there', () => {
    session.applyStates([repo('Crew')]);
    session.state.amend = true;
    expect(row('git.menu.stop_amend')?.disabled).toBe(false);
  });
});
