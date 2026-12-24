import { describe, expect, it } from 'vitest';
import { chooseBase } from './changed-files.mjs';

/** A fake git: `branches` exist as refs/heads (or refs/remotes for `origin/…`), `mergeBases` maps a ref to HEAD's merge-base with it. */
function fakeGit({ branches = [], mergeBases = {} } = {}) {
  return (...args) => {
    if (args[0] === 'show-ref') {
      const ref = args[3];
      return branches.some((b) => ref === `refs/heads/${b}` || ref === `refs/remotes/${b}`) ? '' : null;
    }
    if (args[0] === 'merge-base') return mergeBases[args[2]] ?? null;
    return null;
  };
}

describe('chooseBase', () => {
  it('takes the merge-base with main, then with its remote', () => {
    expect(chooseBase(undefined, fakeGit({ mergeBases: { main: 'f0rk', 'origin/main': '01d' } }))).toEqual({ base: 'f0rk', how: 'merge-base with main' });
    expect(chooseBase(undefined, fakeGit({ mergeBases: { 'origin/main': 'o1' } })).base).toBe('o1');
  });

  it('no candidate: null', () => {
    expect(chooseBase(undefined, fakeGit())).toBeNull();
  });

  it('a branch name given becomes its merge-base with HEAD, never its tip', () => {
    const git = fakeGit({ branches: ['main'], mergeBases: { 'main': 'f0rk' } });
    expect(chooseBase('main', git)).toEqual({ base: 'f0rk', how: 'merge-base with main (the argument)' });
  });

  it('a remote branch name given becomes its merge-base too', () => {
    const git = fakeGit({ branches: ['origin/main'], mergeBases: { 'origin/main': 'r1' } });
    expect(chooseBase('origin/main', git).base).toBe('r1');
  });

  it('a SHA (no branch of that name) is taken as given, even where a merge-base would exist', () => {
    const git = fakeGit({ branches: ['main'], mergeBases: { e39be535c: 'other' } });
    expect(chooseBase('e39be535c', git)).toEqual({ base: 'e39be535c', how: 'e39be535c as given' });
  });

  it('a branch with no merge-base with HEAD is taken as given', () => {
    expect(chooseBase('orphan', fakeGit({ branches: ['orphan'] }))).toEqual({ base: 'orphan', how: 'orphan as given (no merge-base with HEAD)' });
  });
});
