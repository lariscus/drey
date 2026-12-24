import { describe, expect, it } from 'vitest';
import { selectionSourceOf } from './selection-source';

/**
 * Milestone 937, review round 4 (fourth review): the base's selection provider names the file a
 * selection lies in as main judges it — a vault file by path and vault, a never-saved tab with its mark, and a file
 * opened from outside the vaults ("Open with") by its absolute path, so main judges it by the read deny list instead of
 * refusing its `external://` key as outside.
 */
describe('selectionSourceOf', () => {
  it('a vault file names its path and vault', () => {
    expect(selectionSourceOf('v1::notes/a.md', 'x', { vaultId: 'v1', path: 'notes/a.md', existsOnDisk: true })).toEqual({ path: 'notes/a.md', text: 'x', vaultId: 'v1' });
  });

  it('a never-saved tab carries the mark', () => {
    expect(selectionSourceOf('Untitled 1', 'x', { vaultId: null, path: 'Untitled 1', existsOnDisk: false })).toEqual({ path: 'Untitled 1', text: 'x', unsaved: true });
  });

  it('an external file names its absolute path, no key and no mark', () => {
    expect(selectionSourceOf('external://C:/work/a.md', 'x', { vaultId: null, path: 'C:\\work\\a.md', existsOnDisk: true, external: true })).toEqual({ path: 'C:\\work\\a.md', text: 'x' });
  });

  it('no tab: no path', () => {
    expect(selectionSourceOf(null, 'x', null)).toEqual({ path: null, text: 'x' });
  });
});
