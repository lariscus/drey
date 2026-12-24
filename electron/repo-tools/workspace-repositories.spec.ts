import { describe, expect, it } from 'vitest';
import type { WorkspaceState, WorkspaceView } from '../../shared/ipc-api';
import type { RepoRef } from '../../shared/repo-tools';
import { decideAccess } from '../../shared/vault-tools';
import { workspaceRepositories } from './workspace-repositories';

function stateOf(deny: readonly string[] | undefined, problems: readonly string[] = []): WorkspaceState {
  const view = {
    id: 'w',
    active: true,
    problems,
    sources: [
      { name: 'game', kind: 'repository', vaultId: 'game', exists: true, path: 'C:\\work\\game' },
      { name: 'gone', kind: 'repository', vaultId: 'gone', exists: false, path: 'C:\\work\\gone' },
      { name: 'notes', kind: 'main', vaultId: 'notes', exists: true, path: 'C:\\work\\notes' },
    ],
    ...(deny !== undefined ? { deny } : {}),
  } as unknown as WorkspaceView;
  return { enabled: true, workspaces: [view], activeId: 'w', newWorkspacesIn: '' };
}

describe('workspaceRepositories (req-611, req-676)', () => {
  it("hands each repository the active workspace's deny list, the built-in part always in it", () => {
    const repos = workspaceRepositories({ isEnabled: () => true, state: () => stateOf(['*.sql', '!.env']) });
    expect(repos.map((repo) => [repo.name, repo.root])).toEqual([['game', 'C:/work/game']]);
    const deny = repos[0]!.deny!;
    expect(deny.kindOf('db/seed.sql')).toBe('workspace');
    expect(deny.kindOf('.env')).toBe('secret');
    expect(deny.added).toEqual(['*.sql']);
  });

  it('carries the built-in list alone when the definition adds nothing, and nothing outside workspaces', () => {
    const repos = workspaceRepositories({ isEnabled: () => true, state: () => stateOf(undefined) });
    expect(repos[0]!.deny!.kindOf('.git/config')).toBe('folder');
    expect(repos[0]!.deny!.kindOf('db/seed.sql')).toBeNull();
    expect(workspaceRepositories({ isEnabled: () => false, state: () => stateOf(['*.sql']) })).toEqual([]);
  });

  it('closes every repository when the Never read list cannot be read', () => {
    const repos = workspaceRepositories({ isEnabled: () => true, state: () => stateOf(undefined, ['"deny" is not a list of patterns.']) }, true);
    expect(decideAccess({ vaults: { r: repos[0]!.access! } }, 'r', 'src/a.ts')).toBe('none');
  });

  it('closes a repository by the rule on its folder in the main folder, and tells that it holds Private', () => {
    const state = stateOf(undefined);
    const view = { ...state.workspaces[0]!, pia: { default: 'open', folders: { 'main/code': 'local' } }, sources: [{ name: 'game', kind: 'repository', vaultId: 'game', exists: true, path: 'C:/work/notes/code/game' }, { name: 'notes', kind: 'main', vaultId: 'notes', exists: true, path: 'C:/work/notes' }] } as unknown as WorkspaceView;
    const [repo] = workspaceRepositories({ isEnabled: () => true, state: () => ({ ...state, workspaces: [view] }) });
    expect(decideAccess({ vaults: { r: repo!.access! } }, 'r', 'src/a.ts')).toBe('local');
  });

  it('closes every repository when the access lists cannot be read (ADR-0141), even to a reader with the flag', () => {
    const repos = workspaceRepositories({ isEnabled: () => true, state: () => stateOf(undefined, ['"pia" is not a map of the default and the rules.']) }, true);
    const right = repos[0]!.access!;
    expect(decideAccess({ vaults: { r: right } }, 'r', 'src/a.ts')).toBe('none');
  });
});

describe('a repository other workspaces hold too', () => {
  interface Held {
    readonly deny?: readonly string[];
    readonly problems?: readonly string[];
    readonly pia?: WorkspaceView['pia'];
    readonly at?: string;
    readonly real?: string;
  }
  const repoWith = (held: Held): RepoRef => {
    const state = stateOf(['own/']);
    const source = { name: 'theirs', kind: 'folder', vaultId: 'theirs', exists: true, path: held.at ?? 'c:/WORK/game', ...(held.real === undefined ? {} : { real: held.real }) };
    const other = { id: 'o', active: false, problems: held.problems ?? [], deny: held.deny ?? [], pia: held.pia ?? { default: 'open' }, sources: [source] } as unknown as WorkspaceView;
    return workspaceRepositories({ isEnabled: () => true, state: () => ({ ...state, workspaces: [...state.workspaces, other] }) }, true)[0]!;
  };
  const decision = (repo: RepoRef, path: string): string | null => decideAccess({ vaults: { r: repo.access! } }, 'r', path);

  it('adds up what each of them never reads, wherever the list was written for', () => {
    const same = repoWith({ deny: ['*.sql'] });
    expect(['own/a.ts', 'db/seed.sql', 'src/a.ts'].map((path) => same.deny!.kindOf(path))).toEqual(['workspace', 'workspace', null]);
    expect(repoWith({ deny: ['*.sql'], at: 'D:/link', real: 'C:/work/game' }).deny!.kindOf('db/seed.sql')).toBe('workspace');
    const around = repoWith({ deny: ['/game/db'], at: 'C:/work' }).deny!;
    expect(['db/a.txt', 'src/a.ts'].map((path) => around.kindOf(path))).toEqual(['workspace', null]);
    const within = repoWith({ deny: ['/db'], at: 'C:/work/game/src' }).deny!;
    expect(['src/db/a.txt', 'db/a.txt'].map((path) => within.kindOf(path))).toEqual(['workspace', null]);
    expect(repoWith({ deny: ['*.sql'], at: 'C:/work/elsewhere' }).deny!.kindOf('db/seed.sql')).toBeNull();
  });

  it('keeps every pattern of the lists together, however many they are', () => {
    const many = Array.from({ length: 100 }, (_, i) => `x${i}/`);
    expect(repoWith({ deny: many }).deny!.kindOf('x99/a.ts')).toBe('workspace');
  });

  it('is closed while the lists of one of them cannot be read, as far as that one reaches', () => {
    expect(decision(repoWith({ problems: ['"pia" is not a map of the default and the rules.'] }), 'src/a.ts')).toBe('none');
    expect(decision(repoWith({ problems: ['"deny" is not a list of patterns.'], at: 'C:/work' }), 'src/a.ts')).toBe('none');
    const inside = repoWith({ problems: ['"deny" is not a list of patterns.'], at: 'C:/work/game/src' });
    expect(decision(inside, 'src/a.ts')).toBe('none');
    expect(decision(inside, 'lib/a.ts')).not.toBe('none');
  });

  it('follows the open workspace alone in what is Private or Deny (ADR-0130)', () => {
    expect(decision(repoWith({ pia: { default: 'none' } }), 'src/a.ts')).not.toBe('none');
  });
});
