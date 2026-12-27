// @vitest-environment jsdom
/**
 * req-943 (ADR-0133): the Assistant's own chat drawn by the base's target view, the chat note read by the base
 * (`ModelConversation.messages`, req-962) and its rows drawn by its card renderers (req-942). What `thread.ts` drew, as the transcript
 * stand-in (`transcript-fake.ts`) keeps it: the question cards and their Send, every message's stamp, the buttons and
 * where they go, the running turn under the keys it lands with (D-109), the notice and the error line.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ChatNoteTurn, ChatToolEntry } from '../shared/chat-note.js';
import type { TranscriptEntry } from '../../../shared/plugin-api/renderer';
import { chatTurn, modelChatWorld, shortKey } from './model-chat-fake';

const QUESTIONS = [
  { q: 'Platform — macOS, Linux, or both?', options: ['macOS', 'Linux', 'Both'], recommended: 2 },
  { q: 'Who is the keeper?', options: ['The family as a whole', 'Individual squirrels'] },
];
const ASKED: ChatNoteTurn['meta'] = { questions: QUESTIONS };

const keys = (entries: readonly TranscriptEntry[]): string[] => entries.map((entry) => shortKey(entry.key));
/** The messages and the question cards, without the quiet rows a turn may or may not have. */
const skeleton = (entries: readonly TranscriptEntry[]): string[] => keys(entries).filter((key) => /^\d$|\.text$|\.card\d$/.test(key));
const drawn = (entry: TranscriptEntry | undefined): HTMLElement => {
  if (entry?.kind !== 'custom') {
    throw new Error(`no custom entry: ${entry?.key ?? 'none'}`);
  }
  return entry.render();
};
const actionsOf = (entry: TranscriptEntry | undefined) => (entry !== undefined && 'actions' in entry ? (entry.actions ?? []) : []);

describe('the press below an answer that lacked the web', () => {
  const lacked = (tool: ChatToolEntry[] = []): ChatNoteTurn => chatTurn('assistant', 'Not in the notes.', { tool, meta: { needsWeb: true } });
  const press = async (w: ReturnType<typeof modelChatWorld>): Promise<void> => {
    const card = w.entries().map((entry) => (entry.kind === 'custom' ? entry.render() : null)).find((node) => node?.classList.contains('needs-web') || node?.querySelector('.needs-web'));
    (card!.classList.contains('needs-web') ? card! : card!.querySelector<HTMLElement>('.needs-web')!).click();
    await vi.waitFor(() => expect(w.calls.webOn).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  it('turns the web on and has the question replace an answer that only read', async () => {
    const w = modelChatWorld({ turns: [chatTurn('user', 'Which ferry?'), lacked([{ kind: 'call', id: 'r', name: 'vault_read', arguments: {} }])] });
    await press(w);
    expect(w.calls.restartFrom).toEqual(['chats/a.md#t1']);
    expect(w.calls.ask).toEqual([['Which ferry?']]);
  });

  it('leaves an answer that changed something, and says that it stands', async () => {
    const w = modelChatWorld({ turns: [chatTurn('user', 'Enter the ferry.'), lacked([{ kind: 'edit', path: 'a.md', applied: true }])] });
    await press(w);
    expect(w.calls.restartFrom).toEqual([]);
    expect(w.calls.ask).toEqual([['Enter the ferry.', { again: true }]]);
  });

  it('sends nothing when no search is set up any more', async () => {
    const w = modelChatWorld({ turns: [chatTurn('user', 'Which ferry?'), lacked()], noSearch: true });
    await press(w);
    expect([w.calls.restartFrom, w.calls.ask]).toEqual([[], []]);
  });
});

describe('Continue below an answer whose tool rounds were used up', () => {
  it('goes on from there with a question of its own, and stands below the last answer alone', async () => {
    const spent = chatTurn('assistant', 'Three of nine papers read.', { meta: { roundsUsedUp: true } });
    const w = modelChatWorld({ turns: [chatTurn('user', 'Compare the papers.'), spent] });
    const row = w.entries().map((entry) => (entry.kind === 'custom' ? entry.render() : null)).find((node) => node?.classList.contains('go-on') || node?.querySelector('.go-on'));
    row!.querySelector('button')!.click();
    await vi.waitFor(() => expect(w.calls.ask).toEqual([['Continue', { goOn: true }]]));
    expect(w.calls.restartFrom).toEqual([]);
    const broken = modelChatWorld({ turns: [chatTurn('user', 'Compare the papers.'), chatTurn('assistant', 'It broke off.', { meta: { brokeOff: 'HTTP 500' } })] });
    expect(broken.entries().map((entry) => (entry.kind === 'custom' ? entry.render().outerHTML : '')).join('')).toContain('The answer broke off: HTTP 500');
    const older = modelChatWorld({ turns: [chatTurn('user', 'Compare the papers.'), spent, chatTurn('user', 'Later.')] });
    expect(older.entries().some((entry) => entry.kind === 'custom' && entry.render().outerHTML.includes('go-on'))).toBe(false);
  });
});

describe('an errand sent once more (ADR-0176)', () => {
  const errand = { vaultId: 'v', path: 'a.md', line: '!pia such das', at: 0, nth: 0, of: 1 };
  const setup = { turns: [chatTurn('user', 'Errand in a.md: such das'), chatTurn('assistant', 'Not found.', { meta: { needsWeb: true } })], errand };
  const retry = async (w: ReturnType<typeof modelChatWorld>): Promise<void> => {
    actionsOf(w.entry('1.text')).find((one) => one.id === 'retry')!.run();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  it('is still that errand while its line stands', async () => {
    const w = modelChatWorld({ ...setup, openText: 'x\n!pia such das\n' });
    await retry(w);
    expect(w.calls.ask).toEqual([['Errand in a.md: such das', { errand }]]);
  });

  it('leaves the answer where it is once the line is another one, and says so', async () => {
    const w = modelChatWorld({ ...setup, openText: 'Fertig' });
    await retry(w);
    expect([w.calls.ask, w.calls.restartFrom, w.calls.toast.length]).toEqual([[], [], 1]);
  });
});

describe('the question cards of a turn (req-810, on the seam since req-943)', () => {
  it('stand under the answer that asked, and the Send under the last card while no message of his follows', () => {
    const w = modelChatWorld({ turns: [chatTurn('user', 'Go on.'), chatTurn('assistant', 'Two things are open.', { meta: ASKED })] });
    expect(skeleton(w.entries())).toEqual(['0', '1.text', '1.card0', '1.card1', '1.card2', '1.card3']);
    expect(drawn(w.entry('1.card2')).querySelector('.question-send')).not.toBeNull();
  });

  it('close with his answer: the cards stay, the Send goes; and when he typed past them', () => {
    const answered = modelChatWorld({ turns: [chatTurn('assistant', 'Two things are open.', { meta: ASKED }), chatTurn('user', '> Platform', { meta: { answers: [{ q: QUESTIONS[0]!.q, ticks: [0] }] } })] });
    expect(skeleton(answered.entries())).toEqual(['0.text', '0.card0', '0.card1', '0.card2', '1']);
    const past = modelChatWorld({ turns: [chatTurn('assistant', 'Two things are open.', { meta: ASKED }), chatTurn('user', 'Let us settle the platform first.')] });
    expect(skeleton(past.entries())).toEqual(['0.text', '0.card0', '0.card1', '0.card2', '1']);
    expect(drawn(past.entry('0.card1')).classList.contains('question-left')).toBe(true);
  });

  it('the Send goes the way the composer sends, the answers riding the turn', async () => {
    const w = modelChatWorld({ turns: [chatTurn('assistant', 'Two things are open.', { meta: ASKED })] });
    drawn(w.entry('0.card0')).querySelectorAll<HTMLElement>('.qc-option')[1]!.click(); // her recommendation (Both) stands first
    const button = (): HTMLButtonElement | null => drawn(w.entry('0.card2')).querySelector<HTMLButtonElement>('button');
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    expect(button()?.textContent).toBe('Send answer');
    button()?.click();
    await vi.waitFor(() => expect(w.calls.ask).toHaveLength(1));
    expect(w.calls.ask[0]).toEqual(['> Platform — macOS, Linux, or both?\nmacOS', { answers: [{ q: 'Platform — macOS, Linux, or both?', ticks: [0] }] }]);
  });

  it('an ask that does not go out keeps what he ticked: the Send stays ready (review of req-943)', async () => {
    const w = modelChatWorld({ turns: [chatTurn('assistant', 'Two things are open.', { meta: ASKED })], askFails: true });
    drawn(w.entry('0.card0')).querySelectorAll<HTMLElement>('.qc-option')[1]!.click();
    const button = (): HTMLButtonElement | null => drawn(w.entry('0.card2')).querySelector<HTMLButtonElement>('button');
    await vi.waitFor(() => expect(button()?.disabled).toBe(false));
    button()?.click();
    await vi.waitFor(() => expect(w.calls.ask).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    w.chat.render();
    expect(button()?.disabled).toBe(false);
  });
});

const AT = '2026-11-18T09:12:04';
const TOOLS: ChatToolEntry[] = [
  { kind: 'call', id: 'c1', name: 'vault_read', arguments: { path: 'notes/a.md' } },
  { kind: 'result', id: 'c1', content: 'the text' },
  { kind: 'call', id: 'c2', name: 'vault_comment_add', arguments: { path: 'notes/b.md' } },
  { kind: 'result', id: 'c2', content: 'Opened' },
  { kind: 'written', path: 'notes/a.md', sections: ['Plan'] },
];
/** An answered turn with every part: a context chip, thinking, tool rows, a written section, a build line, its reply, comments it left and its usage. */
const FULL = chatTurn('assistant', 'Done.', {
  at: AT,
  meta: { model: 'm', durationMs: 1200, usage: { inputTokens: 10, outputTokens: 5 }, build: { ticket: 'T-0012', note: 'nuts.md' } },
  thinking: 'First read.',
  tool: TOOLS,
  context: [{ path: 'notes/a.md', heading: 'Plan', line: 3 }],
});

describe('a full turn, in the order the thread drew it (req-943)', () => {
  it('chip, thinking, steps, written row, build card, reply, comments line', () => {
    const w = modelChatWorld({ turns: [FULL] });
    expect(keys(w.entries())).toEqual(['0.ctx.card0', '0.think', '0.tools', '0.card0', 'card:0.build', '0.a.text', '0.a.card0', '0.a.card1']);
    expect(drawn(w.entry('0.ctx.card0')).classList.contains('context-chip')).toBe(true);
    expect(drawn(w.entry('0.card0')).textContent).toContain('Plan');
    expect(drawn(w.entry('card:0.build'))).toBe(w.proposal);
    expect(w.calls.handOver).toEqual([['T-0012', 'nuts.md']]);
    const reply = w.entry('0.a.text');
    expect(reply?.kind === 'reply' ? reply.metaNode?.().classList.contains('tx-details') : null).toBe(true);
  });

  it('every message carries the turn stamp for the day labels and the clock under it (req-739, req-809)', () => {
    const w = modelChatWorld({ turns: [FULL] });
    const stamped = w.entries().filter((entry) => 'at' in entry && entry.at === AT);
    expect(keys(stamped)).toEqual(['0.think', '0.tools', '0.a.text']);
    const unstamped = modelChatWorld({ turns: [{ ...FULL, at: null }] });
    expect(unstamped.entries().some((entry) => 'at' in entry && entry.at !== undefined)).toBe(false);
  });

  it("the reply's details hold the time, the model, how long it took and the tokens (req-809)", () => {
    const w = modelChatWorld({ turns: [FULL] });
    const reply = w.entry('0.a.text');
    const button = reply?.kind === 'reply' ? reply.metaNode?.() : undefined;
    document.body.append(button!);
    button!.click();
    const rows = [...document.body.querySelectorAll('.usage-record .usage-row')].map((row) => row.textContent);
    expect(rows.slice(1)).toEqual(['Modelm', 'Duration1 s', 'Input tokens10', 'Output tokens5']);
    document.body.replaceChildren();
  });

  it('a comments line opens the note it names — in its vault when the path names one (req-582, req-832)', async () => {
    const tool: ChatToolEntry[] = [
      { kind: 'call', id: 'c', name: 'vault_comment_add', arguments: { path: 'work:notes/b.md' } },
      { kind: 'result', id: 'c', content: 'Opened' },
    ];
    const w = modelChatWorld({ turns: [chatTurn('assistant', 'Reviewed.', { tool })] });
    const line = drawn(w.entry('0.card0')).querySelector<HTMLElement>('.changed-note-open')!;
    expect([line.textContent, line.title]).toEqual(['b.md1 comment', 'Open the note: work:notes/b.md']);
    line.click();
    await vi.waitFor(() => expect(w.calls.open).toEqual([['notes/b.md', undefined, { vaultId: 'work' }]]));
  });
});

describe('a build line no plugin draws as a card (review of req-943)', () => {
  it('stands as a quiet row that still opens the work', () => {
    const w = modelChatWorld({ turns: [chatTurn('assistant', 'Started.', { meta: { build: { ticket: 'T-0012', note: 'nuts.md' } }, tool: [{ kind: 'call', id: 'w', name: 'vault_section_write', arguments: { path: 'a.md', heading: 'Goals' } }, { kind: 'result', id: 'w', content: 'ok' }] } as never)], noHandOverCards: true });
    const row = drawn(w.entry('card:0.build'));
    expect(row.tagName).toBe('BUTTON');
    row.click();
    expect(w.calls.openHandOver).toEqual(['T-0012']);
  });
});

describe("the chat's buttons go to the chat (req-943, `actOnMessage`)", () => {
  const turns = [chatTurn('user', 'What is open?'), chatTurn('assistant', 'Two things.')];

  it('Replay takes his question back into the composer; Retry asks it again', async () => {
    const w = modelChatWorld({ turns });
    expect(actionsOf(w.entry('0')).map((a) => a.id)).toEqual(['replay', 'copy']);
    expect(actionsOf(w.entry('1.text')).map((a) => a.id)).toEqual(['copy', 'retry', 'insert', 'save-note']);
    actionsOf(w.entry('0')).find((a) => a.id === 'replay')?.run();
    await vi.waitFor(() => expect(w.calls.restarted).toEqual(['What is open?']));
    actionsOf(w.entry('1.text')).find((a) => a.id === 'retry')?.run();
    await vi.waitFor(() => expect(w.calls.ask).toEqual([['What is open?']]));
    expect(w.calls.restartFrom).toEqual(['chats/a.md#t0', 'chats/a.md#t1']);
  });

  it('Insert rests without an open note and puts the answer at the caret with one (`needs: open-note`)', async () => {
    const closed = modelChatWorld({ turns });
    expect(actionsOf(closed.entry('1.text')).find((a) => a.id === 'insert')?.disabled).toBe(true);
    const open = modelChatWorld({ turns, openNote: 'notes/a.md' });
    const insert = actionsOf(open.entry('1.text')).find((a) => a.id === 'insert');
    expect(insert?.disabled).toBeUndefined();
    insert?.run();
    await vi.waitFor(() => expect(open.calls.insert).toEqual(['Two things.']));
  });

  it('Insert puts nothing into the note that would load something from the web, and says so', async () => {
    const w = modelChatWorld({ turns, openNote: 'notes/a.md', noteText: null });
    actionsOf(w.entry('1.text')).find((a) => a.id === 'insert')?.run();
    await vi.waitFor(() => expect(w.calls.toast).toEqual(['This text would load something from the web, so it is not in the note.']));
    expect(w.calls.insert).toEqual([]);
  });

  it('every button rests while a turn runs, the copy aside', () => {
    const w = modelChatWorld({ turns, running: true });
    expect(actionsOf(w.entry('1.text')).map((a) => [a.id, a.disabled === true])).toEqual([['copy', false], ['retry', true], ['insert', true], ['save-note', true]]);
  });
});

describe('the running turn, the notice and the error (req-943)', () => {
  it('his question and her stream stand under the keys the turns land with (D-106, D-109), without buttons', () => {
    const streaming = { taskId: 't', text: 'Half', reasoning: 'Thinking …', tools: [{ id: 'x', name: 'vault_read', argsJson: '{"path":"a.md"}', state: 'running' as const }] };
    const w = modelChatWorld({ turns: [chatTurn('user', 'Hi.'), chatTurn('assistant', 'Hello.')], pending: 'And now?', streaming, running: true });
    expect(keys(w.entries())).toEqual(['0', '1.text', '1.card0', '2', '3.think', '3.tools', '3.text', 'working']);
    expect(actionsOf(w.entry('2'))).toEqual([]);
    const think = w.entry('3.think');
    expect(think?.kind === 'thinking' ? think.live : null).toBe(true);
    const working = w.entries().find((entry) => entry.key === 'working');
    expect(working?.kind === 'notice' ? working.since : null).toBe(1000);
  });

  it('an empty chat says so; a notice and an error line each take a dismiss that clears them', () => {
    expect(keys(modelChatWorld({ turns: [] }).entries())).toEqual(['empty']);
    const w = modelChatWorld({ turns: [chatTurn('user', 'Hi.')], notice: 'Restarted.', error: 'The model is not reachable.' });
    const notice = w.entries().find((entry) => entry.key === 'notice');
    const error = w.entries().find((entry) => entry.key === 'error');
    expect(error?.kind === 'notice' ? [error.tone, error.text] : null).toEqual(['error', 'The model is not reachable.']);
    if (notice?.kind !== 'notice' || error?.kind !== 'notice') {
      throw new Error('no lines');
    }
    notice.dismiss?.();
    error.dismiss?.();
    expect(w.calls.dismiss).toBe(2);
  });

  it('an empty chat keeps its own line beside a notice, and the notice keeps its dismiss (review of req-943)', () => {
    const empty = modelChatWorld({ turns: [] }).entries()[0];
    expect(empty?.kind === 'notice' ? empty.text : null).toBe('Start a chat. Attach a note or file to give it context.');
    const w = modelChatWorld({ turns: [], notice: 'Restarted.' });
    expect(keys(w.entries())).toEqual(['empty', 'notice']);
    const notice = w.entries()[1];
    expect(notice?.kind === 'notice' ? [notice.text, typeof notice.dismiss] : null).toEqual(['Restarted.', 'function']);
  });
});
