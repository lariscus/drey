import { describe, expect, it, vi } from 'vitest';
import type { NoteRewriteResult } from '../../../shared/plugin-api';
import { writePatches } from './write-patches';

type Vault = Parameters<typeof writePatches>[0];

function vaultOf(notes: Record<string, { text: string; dirty?: boolean; result?: NoteRewriteResult; fails?: boolean }>) {
  const written: Record<string, string> = {};
  const key = (path: string, vaultId?: string): string => `${vaultId}:${path}`;
  const vault: Vault = {
    openTab: async (path, opts) => {
      const note = notes[key(path, opts?.vaultId)]!;
      return note.dirty === undefined ? null : { content: note.text, dirty: note.dirty };
    },
    rewrite: async (path, change, opts) => {
      const at = key(path, opts?.vaultId);
      const note = notes[at]!;
      if (note.fails === true) {
        throw new Error('locked');
      }
      const next = change(note.text);
      if (note.result !== undefined || next === null) {
        return note.result ?? { kind: 'unchanged' };
      }
      written[at] = next;
      return { kind: 'written', content: next };
    },
  };
  return { vault, written };
}

const patch = (text: string) => (text.includes('old') ? { after: text.replaceAll('old', 'new'), occurrences: text.split('old').length - 1 } : null);

describe('writePatches', () => {
  it('writes the matching notes and names the ones that changed underneath, going on with the rest', async () => {
    const { vault, written } = vaultOf({
      'a:one.md': { text: 'old old' },
      'b:one.md': { text: 'old', result: { kind: 'conflict' } },
      'a:unsaved.md': { text: 'old', dirty: true },
      'a:locked.md': { text: 'old', fails: true },
      'a:gone.md': { text: 'nothing left' },
      'a:last.md': { text: 'old', dirty: false },
    });
    const log = vi.fn();
    const refs = ['a:one.md', 'b:one.md', 'a:unsaved.md', 'a:locked.md', 'a:gone.md', 'a:last.md'].map((ref) => {
      const [vaultId, path] = ref.split(':') as [string, string];
      return { vaultId, path };
    });
    const result = await writePatches(vault, refs, patch, log);
    expect(written).toEqual({ 'a:one.md': 'new new', 'a:last.md': 'new' });
    expect(result.applied).toEqual([
      { vaultId: 'a', path: 'one.md', occurrences: 2 },
      { vaultId: 'a', path: 'last.md', occurrences: 1 },
    ]);
    expect(result.skipped).toEqual([
      { vaultId: 'b', path: 'one.md' },
      { vaultId: 'a', path: 'unsaved.md' },
      { vaultId: 'a', path: 'locked.md' },
      { vaultId: 'a', path: 'gone.md' },
    ]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('locked'));
  });
});
