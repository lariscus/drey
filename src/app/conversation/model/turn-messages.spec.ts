import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatNoteTurn, ChatToolEntry } from '../../../../shared/conversation';
import { i18n } from '../../../../shared/i18n';
import { blindRefusal, lookedLine } from '../../../../shared/pictures';
import type { ConversationCard, ModelTurn, ModelTurnCards } from '../../../../shared/plugin-api/renderer';
import { questionAt, turnMessages } from './turn-messages';

const t = i18n.t.bind(i18n);
const turn = (role: 'user' | 'assistant', text: string, more: Partial<ChatNoteTurn> = {}): ChatNoteTurn => ({ role, text, at: null, meta: {}, attachments: [], tool: [], context: [], contextStatus: null, start: 0, ...more });
const card = (id: string, text = id): ConversationCard => ({ id, kind: 'card', text });
const messages = (turns: ChatNoteTurn[], cards?: (turn: ModelTurn) => ModelTurnCards) => turnMessages(t, 'c', { turns }, cards);
const READ: ChatToolEntry[] = [
  { kind: 'call', id: 'r', name: 'vault_read', arguments: { path: 'a.md' } },
  { kind: 'result', id: 'r', content: 'text' },
];
const WRITE: ChatToolEntry[] = [
  { kind: 'call', id: 'w', name: 'vault_edit', arguments: { path: 'a.md' } },
  { kind: 'result', id: 'w', content: 'ok' },
  { kind: 'edit', path: 'a.md', applied: true, after: 'new' },
  { kind: 'written', path: 'a.md', sections: ['Plan'] },
];
const usage = { inputTokens: 1, outputTokens: 2 };

describe('the turns of a chat note as messages (req-943, req-962)', () => {
  it('his words and her answer are one message each, with their buttons; a build splits the answer', () => {
    const [his, hers] = messages([turn('user', 'Hi.'), turn('assistant', 'Hello.', { meta: { model: 'm', durationMs: 5 } })]);
    expect([his?.id, his?.actions?.map((one) => one.id), his?.cards]).toEqual(['c#t0', ['replay', 'copy'], undefined]);
    expect([hers?.id, hers?.actions?.map((one) => one.id), hers?.model, hers?.durationMs]).toEqual(['c#t1', ['copy', 'retry', 'insert'], 'm', 5]);
    const built = messages([turn('assistant', 'Started.', { meta: { build: { ticket: 'T-0031' }, usage } })]);
    expect(built.map((one) => [one.id, one.text])).toEqual([['c#t0', ''], ['c#t0.build', 'Analyzing your order · T-0031'], ['c#t0.a', 'Started.']]);
    expect([built[2]!.cards, built[2]!.usage]).toEqual([[], { input: 1, output: 2 }]);
  });

  it('an answer she gave by herself (ADR-0227) is drawn like every other, but for Retry: no message of his could be sent again', () => {
    const back = turn('assistant', 'Take the second.', { meta: { back: 'o1' } });
    expect(messages([turn('user', 'Hi.'), back]).at(-1)!.actions?.map((one) => one.id)).toEqual(['copy', 'insert']);
    const next = (more: ChatNoteTurn): string[] => {
      const seen: string[] = [];
      messages([turn('assistant', 'Which one?'), more], (at) => (seen.push(at.next?.text ?? 'open'), { before: [], steps: {}, written: [], under: [], actions: [] }));
      return seen;
    };
    // A question of hers before it stays open, unless it asks something itself.
    expect([next(back)[0], next({ ...back, meta: { back: 'o1', questions: [{ q: 'A?', options: ['x', 'y'] }] } } as ChatNoteTurn)[0]]).toEqual(['open', 'Take the second.']);
  });

  it('his message carries what the answer to it was given (ADR-0166)', () => {
    const lessons = [{ text: 'A folder can be missing.', from: 'Revisit · T-0018' }];
    expect(messages([turn('user', 'Hi.', { meta: { lessons } }), turn('user', 'And?')]).map((one) => one.given)).toEqual([lessons, undefined]);
  });

  it('an answer that only announces its edit has no text and no buttons; the edit is a row, what came of it its detail', () => {
    const tool: ChatToolEntry[] = [{ kind: 'edit', path: 'a.md', applied: true, after: 'the new text' }, { kind: 'edit', path: 'b.md', applied: false }];
    const [message] = messages([turn('assistant', '[Proposed a change to `a.md`]', { tool })]);
    expect([message!.text, message!.actions]).toEqual(['', undefined]);
    expect(message!.steps?.tools.map((row) => [row.name, row.target, row.detail])).toEqual([
      ['Applied change', 'a.md', 'the new text'],
      ['Discarded proposal', 'b.md', 'The proposal was discarded without changes.'],
    ]);
  });

  it('a note the answer changed with its text before kept gets a line of its own; a write without that text does not', () => {
    const tool: ChatToolEntry[] = [
      { kind: 'written', path: 'trips/a.md', sections: [''], vault: 'v', step: 's1', places: 6 },
      { kind: 'written', path: 'new.md', sections: [''] },
    ];
    const [message] = messages([turn('assistant', 'Done.', { tool })]);
    expect(message!.cards).toEqual([{ id: 'c#t0.n0', kind: 'card', text: 'trips/a.md', asks: false, render: { renderer: 'core.changed-note', data: { vaultId: 'v', path: 'trips/a.md', step: 's1', places: 6 } } }]);
  });

  it('a look shows the very picture that went out under its step; what was not sent has a box before the answer', () => {
    const hash = 'a'.repeat(32);
    const call = (id: string, name: string, path: string, content: string): ChatToolEntry[] => [{ kind: 'call', id, name, arguments: JSON.stringify({ path }) }, { kind: 'result', id, content }];
    const [scan] = messages([turn('assistant', 'Three months.', { tool: call('1', 'vault_look', 'in/a.pdf', lookedLine({ vaultId: 'v', path: 'in/a.pdf', hashes: [hash, hash], pages: { from: 5, to: 6, count: 19 } })) })]);
    expect(scan!.steps?.tools[0]).toMatchObject({ target: 'a.pdf, pages 5 to 6 of 19', pictures: [{ src: `drey-asset://v/looked/${hash}/in/a.pdf?page=5` }, { src: `drey-asset://v/looked/${hash}/in/a.pdf?page=6` }] });
    const [textless] = messages([turn('assistant', 'A scan.', { tool: call('1', 'vault_read', 'in/a.pdf', 'Error: in/a.pdf (2 pages) has no text Drey can read: its pages are pictures (a scan) or empty. Look at the pages with vault_look.') })]);
    expect(textless!.steps?.tools[0]).toMatchObject({ name: 'a.pdf has no text', state: 'done' });
    const [seen] = messages([turn('assistant', 'It says 4.', { tool: call('1', 'vault_look', 'in/a b.png', `in/a b.png is shown.\n${lookedLine({ vaultId: 'v', path: 'in/a b.png', hashes: [hash] })}`) })]);
    expect(seen!.steps?.tools[0]).toMatchObject({ name: 'Looked at', state: 'done', target: 'a b.png', pictures: [{ src: `drey-asset://v/looked/${hash}/in/a%20b.png`, alt: 'in/a b.png' }] });
    expect(seen!.steps?.tools[0]).not.toHaveProperty('result');
    const web: ChatToolEntry[] = [{ kind: 'call', id: '1', name: 'web_picture', arguments: { page: 'https://a.example/p', picture: 'https://b.example/c.jpg' } }, { kind: 'result', id: '1', content: `x\n${lookedLine({ vaultId: 'web', path: 'b.example/c.jpg', hashes: [hash] })}` }];
    expect(messages([turn('assistant', 'A harbour.', { tool: web })])[0]!.steps?.tools[0]).toMatchObject({ name: 'Looked at', target: 'b.example/c.jpg', pictures: [{ src: `drey-asset://web/looked/${hash}/b.example/c.jpg` }] });

    const closed = 'Error: "Health/" in "Notes" is private: only a model trusted with private folders reads it, and you are not one.';
    const kept = messages([turn('assistant', 'I cannot see it.', { tool: [...call('1', 'vault_look', 'in/a.png', blindRefusal('qwen3-8b', 'in/a.png')), ...call('2', 'vault_look', 'in/a.png', blindRefusal('qwen3-8b', 'in/a.png')), ...call('3', 'vault_read', 'Health/letter.pdf', closed), ...call('4', 'vault_read', 'Health/diary.md', closed)] })]);
    expect(kept.map((one) => one.text)).toEqual(['', 'I cannot see it.']);
    expect(kept[0]!.cards?.map((one) => one.render?.data)).toEqual([{ why: 'blind', file: 'in/a.png', model: 'qwen3-8b' }, { why: 'private', file: 'Health/letter.pdf' }]);
    expect(kept[0]!.steps?.tools.map((tool) => [tool.state, tool.result])).toEqual([['called', 'not sent'], ['called', 'not sent'], ['called', 'not sent'], ['failed', expect.stringContaining('is private')]]);
  });

  it('an answer the output limit ended says so first under its words', () => {
    const [cut, whole] = messages([turn('assistant', 'The first ha', { meta: { truncated: true, usage } }), turn('assistant', 'Done.')], ({ id }) => ({ under: [card(`${id}.mine`)] }));
    expect(cut!.cards?.map((one) => one.id)).toEqual(['c#t0.cut', 'c#t0.mine']);
    expect(cut!.cards![0]).toMatchObject({ line: true, title: 'Cut off at the model’s output limit.' });
    expect(whole!.cards?.map((one) => one.id)).toEqual(['c#t1.mine']);
  });

  it('a turn the base cannot draw stands as an error, the others as they are', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const [broken, good] = messages([turn('assistant', 'x', { tool: null as never }), turn('assistant', 'Fine.')]);
    expect([broken?.error?.title, good?.text]).toEqual(['Couldn’t display this reply.', 'Fine.']);
    vi.restoreAllMocks();
  });

  it('a message names its question: itself, or the one an answer replied to', () => {
    const turns = [turn('assistant', 'Welcome.'), turn('user', 'Q'), turn('assistant', 'A'), turn('assistant', 'B')];
    const at = (id: string): number | undefined => questionAt('c', turns, id)?.index;
    expect(['c#t1', 'c#t2', 'c#t3.a', 'c#t0', 'c#t4', 'd#t1', 'c'].map(at)).toEqual([1, 1, 1, undefined, undefined, undefined, undefined]);
  });
});

describe("the responder's cards of a turn (req-962, `cards`)", () => {
  beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
  afterEach(() => vi.restoreAllMocks());

  it('are asked for answers only, with what follows; each stands in its place, the tokens on the message', () => {
    const asked: ModelTurn[] = [];
    const all = messages([turn('user', 'Q'), turn('assistant', 'Done.', { tool: READ, meta: { usage } }), turn('user', 'Next')], (at) => {
      asked.push(at);
      return { before: [card(`${at.id}.b`)], steps: { 0: card(`${at.id}.s`) }, under: [card(`${at.id}.u`)] };
    });
    expect(asked.map((at) => [at.id, at.chat, at.turn.text, at.next?.text])).toEqual([['c#t1', 'c', 'Done.', 'Next']]);
    expect(all.map((one) => one.id)).toEqual(['c#t0', 'c#t1.ctx', 'c#t1', 'c#t2']);
    expect(all[2]!.steps?.entries).toEqual([{ card: card('c#t1.s') }]);
    expect(all[2]!.cards?.map((one) => one.render?.renderer ?? one.id)).toEqual(['c#t1.u']);
    expect(all[2]!.usage).toEqual({ input: usage.inputTokens, output: usage.outputTokens });
  });

  it('a written card stands between the steps and the answer in place of the writing calls; without one the calls stay out of the steps', () => {
    const wrote = turn('assistant', 'Wrote it.', { tool: [...READ, ...WRITE] });
    const [head, reply] = messages([wrote], (at) => ({ written: [card(`${at.id}.w`)] }));
    expect([head!.id, head!.steps?.tools.length, head!.cards?.length, reply!.id, reply!.text]).toEqual(['c#t0', 1, 1, 'c#t0.a', 'Wrote it.']);
    const [plain, none] = messages([wrote]);
    expect([plain!.text, plain!.steps?.tools.length, none]).toEqual(['Wrote it.', 1, undefined]);
  });

  it('its own buttons stand after Copy, Retry and Insert, and none takes the name of one of them', () => {
    const save = { id: 'save', label: 'Save', icon: 'save' };
    const [answer] = messages([turn('assistant', 'Done.')], () => ({ actions: [{ id: 'retry', label: 'Mine' }, save] }));
    expect(answer!.actions?.map((one) => one.id)).toEqual(['copy', 'retry', 'insert', 'save']);
    expect(answer!.actions?.filter((one) => one.label === 'Mine')).toEqual([]);
  });

  it.each<[string, unknown]>([
    ['throws', () => { throw new Error('broke'); }],
    ['returns a promise', () => Promise.resolve({ under: [card('c#t0.u')] })],
    ['returns a promise that fails', () => Promise.reject(new Error('late'))],
    ['returns nothing', () => undefined],
    ['returns no lists', () => ({ before: 'x', steps: 7, written: {}, under: [null, 3, { id: 'elsewhere' }], actions: [null, 'x', { id: 'y' }] })],
  ])('a hook that %s leaves the words, the steps and the tokens as they are', (_what, hook) => {
    for (const tool of [READ, [...READ, ...WRITE]]) {
      const [answer] = messages([turn('assistant', 'Done.', { tool, meta: { usage } })], hook as never);
      expect([answer!.text, answer!.steps?.tools.map((row) => row.target), answer!.cards, answer!.usage]).toEqual(['Done.', ['a.md'], [], { input: 1, output: 2 }]);
    }
  });
});

describe('the line under a cut answer', () => {
  it('names a full context window apart from the output limit', () => {
    const [cut, full] = messages([turn('assistant', 'a', { meta: { truncated: true } }), turn('assistant', 'b', { meta: { truncated: true, contextFull: true } })]);
    const lines = JSON.stringify([cut, full]);
    expect(lines).toContain(t('conversation.turn.cut'));
    expect(JSON.stringify(full)).toContain(t('conversation.turn.context_full'));
  });
});

describe('the line above what the model still reads', () => {
  const turns = ['1', '2', '3', '4'].flatMap((at) => [turn('user', `Q${at}`), turn('assistant', `A${at}`, { at })]);
  const shown = (manifests: Record<string, { conversationTurns: number; droppedTurns: number }>, of = turns) => turnMessages(t, 'c', { turns: of, manifests: manifests as never }).map(({ id, cards }) => (id === 'c.unread' ? cards?.[0]?.title : id));
  const LINE = t('conversation.turn.unread_above');

  it('stands before the first message that went along with the newest answer', () => {
    expect(shown({ 4: { conversationTurns: 2, droppedTurns: 4 } })).toEqual(['c#t0', 'c#t1', 'c#t2', 'c#t3', LINE, 'c#t4', 'c#t5', 'c#t6', 'c#t7']);
    expect(LINE).toContain('no longer reads what is above');
  });

  it('is not there while the newest answer had everything, whatever an earlier one had', () => {
    expect(shown({ 3: { conversationTurns: 2, droppedTurns: 2 }, 4: { conversationTurns: 6, droppedTurns: 0 } })).not.toContain(LINE);
  });

  it('counts past a question that never got an answer, and stands above his own where nothing else went along', () => {
    const failed = [...turns.slice(0, 6), turn('user', 'Lost'), ...turns.slice(6)];
    expect(shown({ 4: { conversationTurns: 2, droppedTurns: 4 } }, failed).indexOf(LINE)).toBe(4);
    expect(shown({ 4: { conversationTurns: 0, droppedTurns: 6 } }).indexOf(LINE)).toBe(6);
  });
});
