import { describe, expect, it } from 'vitest';
import { parseChatNote } from './parse';
import type { ChatNoteTurn } from './types';
import { appendEditOutcome, appendTurn } from './write';

const turn = (text: string, meta: ChatNoteTurn['meta'] = {}): ChatNoteTurn => ({ role: 'assistant', at: null, meta, text, attachments: [], tool: [], context: [], contextStatus: null, start: 0 });
const HEAD = '---\nkind: chat\n---\n';

describe('a turn nobody asked for (ADR-0214)', () => {
  it('keeps its things over a write and a read, and no mangled one', () => {
    const news = [{ ability: 'demo', id: 'a "1" -->', why: 'waits' as const }, { ability: 'demo', id: '2', why: 'broken' as const, closed: true as const }];
    const read = parseChatNote(appendTurn(HEAD, turn('Ready.', { news }))).turns[0]!;
    expect([read.meta.news, read.text]).toEqual([news, 'Ready.']);
    const mangled = parseChatNote(`${HEAD}\n## Assistant\n<!-- drey: {"news":[{"ability":"demo"},{"ability":"demo","id":"1","why":"soon"}]} -->\n\nHm.\n`);
    expect(mangled.turns[0]!.meta.news).toBeUndefined();
  });

  it('gets no outcome of the answer before it', () => {
    const note = appendTurn(appendTurn(HEAD, turn('Changed.')), turn('Ready.', { news: [{ ability: 'demo', id: '1', why: 'waits' }] }));
    const { turns } = parseChatNote(appendEditOutcome(note, { path: 'a.md', applied: true }));
    expect(turns.map(({ tool }) => tool.length)).toEqual([1, 0]);
  });
});
