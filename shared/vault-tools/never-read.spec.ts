import { describe, expect, it } from 'vitest';
import type { AccessWorkspace } from './access';
import { vaultAccessOf } from './access';
import { neverReadBy } from './never-read';

const workspace = (active: boolean, deny: readonly string[], sources: AccessWorkspace['sources']): AccessWorkspace => ({ active, deny, sources });

/** What the open workspace's one folder (`mine`) refuses under a second workspace's list. */
function refused(deny: readonly string[], theirs: { readonly vaultId: string; readonly path: string; readonly real?: string }, own: readonly string[] = []): (path: string) => boolean {
  const access = vaultAccessOf([workspace(true, own, [{ name: 'N', kind: 'main', vaultId: 'mine', path: 'C:/notes/sub' }]), workspace(false, deny, [{ name: 'O', kind: 'main', ...theirs }])], true);
  return (path) => neverReadBy(access, 'mine', path);
}

describe('*Never read* over every workspace that holds a folder', () => {
  it('holds in a folder of a workspace that another one opens by itself', () => {
    const never = refused(['geheim/', '/sub/rooted'], { vaultId: 'outer', path: 'C:/notes' });
    expect(['geheim/a.md', 'rooted/a.md', 'a.md'].map(never)).toEqual([true, true, false]);
  });

  it('holds in the part of a folder another workspace opens by itself', () => {
    const never = refused(['/rooted'], { vaultId: 'inner', path: 'C:/notes/sub/deep' });
    expect(['deep/rooted/a.md', 'rooted/a.md'].map(never)).toEqual([true, false]);
  });

  it('holds where the same folder is reached through a link', () => {
    expect(refused(['geheim/'], { vaultId: 'linked', path: 'D:/link', real: 'C:/notes/sub' })('geheim/a.md')).toBe(true);
    expect(refused(['geheim/'], { vaultId: 'other', path: 'D:/other' })('geheim/a.md')).toBe(false);
  });

  it('holds by every way the two folders lie in each other, not only by the first one found', () => {
    // `mine` is a junction inside the other workspace's folder that leads elsewhere in it.
    const theirs: AccessWorkspace = workspace(false, ['/link/by-name', '/geheim/by-place'], [{ name: 'O', kind: 'main', vaultId: 'outer', path: 'C:/notes' }]);
    const mine: AccessWorkspace = workspace(true, [], [{ name: 'N', kind: 'main', vaultId: 'mine', path: 'C:/notes/link', real: 'C:/notes/geheim' }]);
    const access = vaultAccessOf([mine, theirs], true);
    expect(['by-name/a.md', 'by-place/a.md', 'a.md'].map((path) => neverReadBy(access, 'mine', path))).toEqual([true, true, false]);
  });

  it('reads the lists once for all paths they are asked about', () => {
    let read = 0;
    const deny = ['geheim/', '*.sql'];
    const counted = new Proxy(deny, { get: (target, key) => ((read += key === Symbol.iterator ? 1 : 0), Reflect.get(target, key) as unknown) });
    const never = refused(counted, { vaultId: 'mine', path: 'C:/notes/sub' });
    never('a.md');
    const first = read;
    Array.from({ length: 50 }, (_, i) => never(`b${i}.md`));
    expect(first).toBeGreaterThan(0);
    expect(read).toBe(first);
  });

  it('keeps every pattern of the lists together, however many they are', () => {
    const many = Array.from({ length: 100 }, (_, i) => `x${i}/`);
    expect(refused(many, { vaultId: 'mine', path: 'C:/notes/sub' }, ['own/'])('x99/a.md')).toBe(true);
  });
});
