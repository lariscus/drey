import { describe, expect, it } from 'vitest';
import { ACCESS_LISTS_NOT_SENT, parseRegisteredWorkspaces, readableRegisteredWorkspaces, registeredWorkspacesOrFail, ruledWorkspacesOrFail } from './registered';

const ONE = [{ id: 'w', name: 'W', sources: [{ name: 'notes', kind: 'main', path: '/notes', vaultId: 'v' }], deny: ['*.sql'] }];

describe('the registered workspaces as a judging reader reads them (D-350)', () => {
  it('rejects a key that was never sent: no list is not "no folder closed"', () => {
    expect(() => registeredWorkspacesOrFail(undefined)).toThrow(ACCESS_LISTS_NOT_SENT);
  });

  it('rejects a key that holds no list', () => {
    expect(() => registeredWorkspacesOrFail({ workspaces: ONE })).toThrow(ACCESS_LISTS_NOT_SENT);
    expect(() => registeredWorkspacesOrFail(null)).toThrow(ACCESS_LISTS_NOT_SENT);
  });

  it('reads an empty list Drey sent as no workspaces, and a list as the display reader does', () => {
    expect(registeredWorkspacesOrFail([])).toEqual([]);
    expect(registeredWorkspacesOrFail(ONE)).toEqual(parseRegisteredWorkspaces(ONE));
    expect(ruledWorkspacesOrFail(ONE)[0]?.deny).toEqual(['*.sql']);
  });

  it('gives who is no judge the names and folders only, never the lists', () => {
    const ruled = [{ ...ONE[0], pia: { default: 'none' }, piaUnreadable: true, denyUnreadable: true, listsProblem: 'its drive is away', definitionFile: '/notes/.drey/workspace.md' }];
    const lists = ['pia', 'piaUnreadable', 'deny', 'denyUnreadable', 'definitionFile', 'listsProblem'];
    for (const [workspace] of [parseRegisteredWorkspaces(ruled), readableRegisteredWorkspaces(ruled) ?? [], registeredWorkspacesOrFail(ruled)]) {
      expect(workspace).toMatchObject({ id: 'w', sources: [{ path: '/notes' }] });
      expect(Object.keys(workspace ?? {}).filter((key) => lists.includes(key))).toEqual([]);
    }
    expect(Object.keys(ruledWorkspacesOrFail(ruled)[0] ?? {})).toEqual(expect.arrayContaining(lists.filter((key) => key !== 'listsProblem'))); // that one is the check's own (`currentLists`)
  });

  it('tells which workspace is the notes folder, so a reader of projects can leave one out', () => {
    expect(parseRegisteredWorkspaces(['only', 'also', 'odd'].map((notes) => ({ ...ONE[0], notes }))).map(({ notes }) => notes)).toEqual(['only', 'also', undefined]);
  });

  it('keeps the display reader lenient: an absent key is no workspaces there', () => {
    expect(parseRegisteredWorkspaces(undefined)).toEqual([]);
  });
});

describe('a list with an entry that does not read (D-350)', () => {
  const NO_MAIN = { id: 'x', sources: [{ name: 'code', kind: 'repository', path: '/code', vaultId: 'c' }], deny: ['secret/**'] };
  const BAD_FOLDER = { ...ONE[0], sources: [...ONE[0]!.sources, { name: 'odd', kind: 'garden', path: '/odd', vaultId: 'o' }] };

  it('locks the whole list: the dropped entry would lose its rules while the rest read as complete', () => {
    for (const raw of [[...ONE, NO_MAIN], [...ONE, null], [...ONE, { sources: ONE[0]!.sources }], [BAD_FOLDER]]) {
      expect(readableRegisteredWorkspaces(raw)).toBeNull();
      expect(() => registeredWorkspacesOrFail(raw)).toThrow(ACCESS_LISTS_NOT_SENT);
    }
  });

  it('a folder without a path names nothing to judge, so it does not lock the list', () => {
    const noPath = [{ ...ONE[0], sources: [...ONE[0]!.sources, { name: 'gone', kind: 'folder', path: '', vaultId: 'g' }] }];
    expect(readableRegisteredWorkspaces(noPath)).toEqual(parseRegisteredWorkspaces(noPath));
  });
});

