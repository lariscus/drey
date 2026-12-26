import { describe, expect, it } from 'vitest';
import { appendTurn, lessonsToRecord, parseChatNote, type ChatNoteTurn } from './index';

const FROM = 'Revisit · T-0018';
const turn = (meta: ChatNoteTurn['meta']): ChatNoteTurn => ({ role: 'user', at: null, meta, text: 'Where?', attachments: [], tool: [], context: [], contextStatus: null, start: 0 });

describe('what earlier work learned, in the chat note (ADR-0166)', () => {
  it('comes back as it was given, an empty list too', () => {
    const lessons = [{ text: '`npm run try` copies the notes.', from: FROM }];
    const text = appendTurn(appendTurn('', turn({ lessons })), turn({ lessons: [] }));
    expect(parseChatNote(text).turns.map((one) => one.meta.lessons)).toEqual([lessons, []]);
  });

  it('a mangled list is none, and the rest of the comment stands', () => {
    const [read] = parseChatNote('## User\n<!-- drey: {"lessons":[{"text":4}],"selection":"none"} -->\n\nWhere?\n').turns;
    expect(read!.meta).toEqual({ selection: 'none' });
  });

  it('is recorded where it differs from the turn before, and never as a first nothing', () => {
    const given = [{ text: 'a', from: FROM }];
    expect(lessonsToRecord([], [])).toEqual({});
    expect(lessonsToRecord([], given)).toEqual({ lessons: given });
    expect(lessonsToRecord([turn({ lessons: given }), turn({})], given)).toEqual({});
    const two = [...given, { text: 'b', from: FROM }];
    expect(lessonsToRecord([turn({ lessons: two })], [...two].reverse())).toEqual({});
    expect(lessonsToRecord([turn({ lessons: two })], [given[0]!, { text: 'c', from: FROM }])).toMatchObject({ lessons: [{}, { text: 'c' }] });
    expect(lessonsToRecord([turn({ lessons: given })], [])).toEqual({ lessons: [] });
    expect(lessonsToRecord([turn({ lessons: [] })], [])).toEqual({});
  });
});
