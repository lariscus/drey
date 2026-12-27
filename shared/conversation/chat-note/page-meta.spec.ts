import { describe, expect, it } from 'vitest';
import { parseChatNote, serializeTurn, type ChatNoteTurn } from '.';

const page = { call: 0, site: 'ferries.example', address: 'https://ferries.example/fares', title: 'Ferries --> <!-- x', state: 'read' as const, plain: 'no-text' as const, at: '2026-12-26T13:32:00.000Z', lines: 38 };
const turn = (pages: unknown): ChatNoteTurn => ({ role: 'assistant', at: '2026-12-26T14:33:00', text: 'It costs 96 euro.', attachments: [], context: [], contextStatus: null, start: 0, tool: [], meta: { pages: pages as (typeof page)[] } });

describe('the pages of a turn in its note', () => {
  it('come back as they were, and a title cannot end the comment they stand in', () => {
    const note = serializeTurn(turn([page]));
    expect(note.match(/-->/g)).toHaveLength(1);
    expect(parseChatNote(note).turns[0]?.meta.pages).toEqual([page]);
  });

  it('keep what was typed and pressed, without what is no text', () => {
    const did = { filled: [{ label: 'Date', value: '2027-07-03' }], pressed: 'Show --> sailings' };
    const back = (meta: object): unknown => parseChatNote(serializeTurn(turn([{ ...page, via: 'use', ...meta }]))).turns[0]?.meta.pages?.[0];
    expect(back({ did })).toEqual({ ...page, via: 'use', did });
    expect(back({ state: 'denied', did: { filled: [{ label: 'Date', value: 3 }, null], pressed: 7 } })).toEqual({ ...page, via: 'use', state: 'denied', did: { filled: [] } });
  });

  it('are left out when somebody wrote something else there', () => {
    expect(parseChatNote(serializeTurn(turn([{ call: 'x' }, 7]))).turns[0]?.meta.pages ?? []).toEqual([]);
  });
});
