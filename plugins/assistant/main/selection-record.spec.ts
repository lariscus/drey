import { describe, expect, it } from 'vitest';
import { parseChatNote, serializeTurn, type ChatNoteTurn } from '../shared/chat-note.js';
import { selectionRecordOf } from './selection-record';

/**
 * Milestone 937, H-a: the owner's turn records the file its quoted selection came from (`meta.selection`); M-a: a turn
 * that quotes none is stamped `none`. What binds a conversation by that file is `conversation-binding.spec.ts`'s.
 */
const turn = (meta: ChatNoteTurn['meta']): ChatNoteTurn => ({ role: 'user', at: null, meta, text: 'q', attachments: [], tool: [], context: [], contextStatus: null, start: 0 });

describe('H-a: the record of a quoted selection', () => {
  it('names the file: its own, else the note’s, else the doc key’s; none known is `{}`', () => {
    expect(selectionRecordOf({ selection: 'x', selectionIn: { path: 'private/p.md', vaultId: 'v1' }, note: null })).toEqual({ path: 'private/p.md', vault: 'v1' });
    expect(selectionRecordOf({ selection: 'x', note: null, noteKey: 'v1::private/p.md' })).toEqual({ path: 'private/p.md', vault: 'v1' });
    expect(selectionRecordOf({ selection: 'x', note: null })).toEqual({});
    expect(selectionRecordOf({ note: null })).toBe('none');
  });

  it('survives the chat note, the stamp `none` too', () => {
    const read = (meta: ChatNoteTurn['meta']) => parseChatNote(`---\nkind: chat\n---\n\n${serializeTurn(turn(meta))}`).turns[0]?.meta.selection;
    expect(read({ selection: { path: 'private/p.md', vault: 'v1' } })).toEqual({ path: 'private/p.md', vault: 'v1' });
    expect(read({ selection: 'none' })).toBe('none');
  });
});
