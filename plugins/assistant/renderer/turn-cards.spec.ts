/**
 * The Assistant's own cards of an answer (req-943, req-962) as they stand in the messages the base makes of its chat
 * note: the context chip, the task block, the written sections, the view, the questions, the comments.
 */
import { describe, expect, it } from 'vitest';
/* eslint-disable @typescript-eslint/no-restricted-imports -- the spec stands in for the host: its catalog and its messages */
import { i18n } from '../../../shared/i18n';
import { turnMessages } from '../../../src/app/conversation/model/turn-messages';
import type { ChatNoteTurn, ChatToolEntry } from '../shared/chat-note.js';
import { THING_RENDERER } from './ability-card';
import { CARD_RENDERER } from './card-renderers';
import { chatTurn } from './model-chat-fake';
import { REPORT_RENDERER } from './report-card';
import { turnCards } from './turn-cards';

const t = i18n.t.bind(i18n);
const messagesOf = (...turns: ChatNoteTurn[]) => turnMessages(t, 'c', { turns }, (turn) => turnCards(t, turn));
const ids = (...turns: ChatNoteTurn[]): string[] => messagesOf(...turns).map((message) => message.id);

describe("the Assistant's cards of a turn", () => {
  it("under her answer: the view, the questions and their Send, what it left beside the note, and the tokens on the message; his turn's meta draws none", () => {
    const meta = { view: { label: 'Writing', layout: {}, plan: { columns: [] } }, questions: [{ q: 'Platform?', options: ['A', 'B'] }], usage: { inputTokens: 1, outputTokens: 2 } };
    const tool: ChatToolEntry[] = [{ kind: 'call', id: 'c', name: 'vault_comment_add', arguments: { path: 'notes/b.md' } }, { kind: 'result', id: 'c', content: 'Opened' }];
    const [his, hers] = messagesOf(chatTurn('user', 'Hi.', { meta } as never), chatTurn('assistant', 'Hello.', { meta, tool } as never));
    expect(his?.cards ?? []).toEqual([]);
    expect((hers?.cards ?? []).map((card) => card.render?.renderer ?? card.title)).toEqual([CARD_RENDERER.view, CARD_RENDERER.question, CARD_RENDERER.send, CARD_RENDERER.left, REPORT_RENDERER]);
    expect(hers?.usage).toEqual({ input: 1, output: 2 });
  });

  it('say whether they wait for an answer: a question, a view and a report until he decided, the rest never', () => {
    const meta = { view: { label: 'Writing', layout: {}, plan: { columns: [] } }, questions: [{ q: 'Platform?', options: ['A', 'B'] }], needsWeb: true };
    const report = (state: string): ChatToolEntry => ({ kind: 'report', id: state, vault: 'v', path: 'a.md', text: 'T', state }) as ChatToolEntry;
    const turn = chatTurn('assistant', 'Hello.', { meta, context: [{ path: 'a.md', heading: 'A', line: 1 }], tool: [report('open'), report('filed'), { kind: 'written', path: 'a.md', sections: ['Plan'] }] } as never);
    const asking = (decided: boolean, ...turns: ChatNoteTurn[]) => turnMessages(t, 'c', { turns }, (at) => turnCards(t, at, () => decided)).flatMap((message) => message.cards ?? []).filter((card) => card.asks !== false).map((card) => card.render?.renderer);
    expect(asking(false, turn)).toEqual([REPORT_RENDERER, CARD_RENDERER.view, CARD_RENDERER.question, CARD_RENDERER.send]);
    expect(asking(true, turn, chatTurn('user', 'A.'))).toEqual([REPORT_RENDERER]);
  });

  it('what nobody asked for has a row above each sentence, no Retry, and leaves a question before it open', () => {
    const news = [{ ability: 'demo', id: '1', why: 'waits' as const }, { ability: 'demo', id: '2', why: 'broken' as const }];
    const asked = chatTurn('assistant', 'Hello.', { meta: { questions: [{ q: 'Platform?', options: ['A', 'B'] }] } });
    const [, first, said, second, saidToo, ...more] = messagesOf(asked, chatTurn('assistant', 'The plan is ready.\n\nIt stopped.', { meta: { news } }));
    expect([first, second].map((message) => message?.cards?.map(({ render }) => render))).toEqual([[{ renderer: THING_RENDERER, data: news[0] }], [{ renderer: THING_RENDERER, data: news[1] }]]);
    expect([said?.plain, saidToo?.plain]).toEqual([true, true]);
    expect([said, saidToo].map((message) => [message?.text, message?.actions?.map(({ id }) => id)])).toEqual([['The plan is ready.', ['copy']], ['It stopped.', ['copy']]]);
    expect(more).toEqual([]);
    expect(messagesOf(asked, chatTurn('assistant', 'Ready.', { meta: { news: news.slice(0, 1) } }))[0]!.cards!.some(({ asks }) => asks !== false)).toBe(true);
    // Changed by hand: nobody can tell which sentence is whose.
    expect(messagesOf(chatTurn('assistant', 'One.', { meta: { news } })).map(({ text, cards }) => [text, cards?.length ?? 0])).toEqual([['', 2], ['One.', 0]]);
  });

  it('the button for the web stands below the last answer alone, and keeps an answer that did something', () => {
    const lacked = (tool: ChatToolEntry[] = [], meta = {}) => chatTurn('assistant', 'Not in the notes.', { tool, meta: { needsWeb: true, ...meta } });
    const web = (...turns: ChatNoteTurn[]) => messagesOf(...turns).flatMap((message) => message.cards ?? []).filter((card) => card.render?.renderer === CARD_RENDERER.web);
    const call = (name: string): ChatToolEntry => ({ kind: 'call', id: name, name, arguments: {} });
    expect(web(chatTurn('user', 'When?'), lacked(), chatTurn('user', 'Well?'))).toEqual([]);
    expect(web(chatTurn('user', 'When?'), chatTurn('assistant', 'At noon.'))).toEqual([]);
    const keep = (turn: ChatNoteTurn): unknown => web(chatTurn('user', 'When?'), turn)[0]?.render?.data;
    expect(keep(lacked([call('vault_read'), call('needs_web')]))).toEqual({ keep: false });
    for (const did of [lacked([call('vault_edit')]), lacked([call('a_new_tool')]), lacked([{ kind: 'edit', path: 'a.md', applied: true }]), lacked([{ kind: 'report', id: 'r', vault: 'v', path: 'a.md', text: 'T', state: 'open' }]), lacked([], { build: { ticket: 'T-1' } })]) {
      expect(keep(did)).toEqual({ keep: true });
    }
  });

  it('a context chip opens the turn; a written section splits it around the answer, named by its file where it has no name', () => {
    expect(ids(chatTurn('assistant', 'Hello.', { context: [{ path: 'a.md', heading: 'A', line: 1 }] }))).toEqual(['c#t0.ctx', 'c#t0']);
    const [head, reply] = messagesOf(chatTurn('assistant', 'Wrote it.', { tool: [{ kind: 'written', path: 'notes/a.md', sections: [] }] }));
    expect([head!.id, reply!.id]).toEqual(['c#t0', 'c#t0.a']);
    expect(head!.cards?.map((card) => [card.render?.renderer, card.text])).toEqual([[CARD_RENDERER.written, 'a.md']]);
  });

  it('the edit rows give way to the section rows in a turn that wrote', () => {
    const tool: ChatToolEntry[] = [
      { kind: 'edit', path: 'notes/a.md', applied: true, after: 'the new text' },
      { kind: 'written', path: 'notes/a.md', sections: ['Plan'] },
    ];
    const [head] = messagesOf(chatTurn('assistant', 'Wrote.', { tool }));
    expect([head!.steps, head!.cards?.map((card) => card.text)]).toEqual([undefined, ['Plan']]);
  });

  it('a tasks_list call with its result is one card of the task renderer, in its place among the rows', () => {
    const tool: ChatToolEntry[] = [
      { kind: 'call', id: 'r', name: 'vault_read', arguments: { path: 'a.md' } },
      { kind: 'result', id: 'r', content: 'text' },
      { kind: 'call', id: 'l', name: 'tasks_list', arguments: {} },
      { kind: 'result', id: 'l', content: 'No tasks found.' },
    ];
    const entries = messagesOf(chatTurn('assistant', 'None open.', { tool }))[0]!.steps?.entries ?? [];
    expect(entries.map((entry) => ('card' in entry ? entry.card.render?.renderer : 'tool'))).toEqual(['tool', CARD_RENDERER.tasks]);
  });
});
