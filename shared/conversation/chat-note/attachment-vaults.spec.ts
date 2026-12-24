import { describe, expect, it } from 'vitest';
import { appendTurn, parseChatNote, serializeTurn, type ChatNoteTurn } from './index';

/** ADR-0141: a stored attachment keeps the vault main read it in, in the meta comment — never in the link. */
const turn = (attachments: ChatNoteTurn['attachments']): ChatNoteTurn => ({
  role: 'user',
  at: '2026-12-21T10:00:00',
  meta: {},
  text: 'Compare the two.',
  attachments,
  tool: [],
  context: [],
  contextStatus: null,
  start: 0,
});

describe('chat note attachments carry their vault id (ADR-0141)', () => {
  it('writes the vault ids into the meta comment and reads them back onto the attachments', () => {
    const written = appendTurn('', turn([{ kind: 'note', path: 'a/one.md', vaultId: 'v2' }, { kind: 'image', path: 'a/pic.png', alt: '', vaultId: 'v1' }, { kind: 'note', path: 'old.md' }]));
    expect(written).toContain('"attachmentVaults":{"a/one.md":"v2","a/pic.png":"v1"}');
    expect(written).toContain('[[a/one.md]]');
    const [read] = parseChatNote(written).turns;
    expect(read?.attachments).toEqual([{ kind: 'note', path: 'a/one.md', vaultId: 'v2' }, { kind: 'image', path: 'a/pic.png', alt: '', vaultId: 'v1' }, { kind: 'note', path: 'old.md' }]);
    expect(read?.meta).toEqual({});
  });

  it('a turn without vault ids writes no meta comment, as before', () => {
    expect(serializeTurn(turn([{ kind: 'note', path: 'old.md' }]))).not.toContain('<!-- drey:');
  });

  it('drops a malformed attachmentVaults entry', () => {
    const text = '## User — 2026-12-21T10:00:00\n<!-- drey: {"attachmentVaults":{"a.md":7,"b.md":"v1"}} -->\n\nHi.\n\n[[a.md]]\n[[b.md]]\n';
    expect(parseChatNote(text).turns[0]?.attachments).toEqual([{ kind: 'note', path: 'a.md' }, { kind: 'note', path: 'b.md', vaultId: 'v1' }]);
  });
});
